import express from 'express';
import { exec, spawn } from 'child_process';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

// Health check
app.get('/', (req, res) => res.json({ status: 'ok' }));

// Get video info (title, thumbnail, duration) without downloading
app.get('/info', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'Missing url parameter' });

  exec(
    `yt-dlp --dump-json --no-playlist "${url}"`,
    { timeout: 15000 },
    (err, stdout, stderr) => {
      if (err) {
        console.error('yt-dlp info error:', stderr);
        return res.status(500).json({ error: 'Could not fetch video info. Check the URL.' });
      }
      try {
        const info = JSON.parse(stdout);
        res.json({
          title: info.title,
          thumbnail: info.thumbnail,
          duration: info.duration,
          uploader: info.uploader,
        });
      } catch {
        res.status(500).json({ error: 'Failed to parse video info' });
      }
    }
  );
});

// Stream the video directly to the browser
app.get('/stream', (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'Missing url parameter' });

  // Set headers for video streaming
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Transfer-Encoding', 'chunked');
  res.setHeader('Cache-Control', 'no-cache');

  // yt-dlp: best mp4 format, pipe to stdout, no disk writes
  const ytdlp = spawn('yt-dlp', [
    '-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
    '--no-playlist',
    '-o', '-',      // output to stdout
    '--quiet',
    url,
  ]);

  // Pipe yt-dlp stdout straight to the HTTP response
  ytdlp.stdout.pipe(res);

  ytdlp.stderr.on('data', (data) => {
    console.error('yt-dlp stderr:', data.toString());
  });

  ytdlp.on('error', (err) => {
    console.error('yt-dlp spawn error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Streaming failed' });
    }
  });

  ytdlp.on('close', (code) => {
    if (code !== 0) console.warn(`yt-dlp exited with code ${code}`);
    res.end();
  });

  // If client disconnects, kill yt-dlp
  req.on('close', () => ytdlp.kill());
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Reel streamer running on port ${PORT}`));
