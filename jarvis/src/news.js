// Titulares del mundo vía RSS, actualizados en segundo plano.
const Parser = require('rss-parser');
const cfg = require('./config');

const parser = new Parser({ timeout: 8000 });
let cache = [], lastFetch = 0, fetching = false;

async function refresh() {
  if (fetching) return;
  fetching = true;
  const items = [];
  for (const url of cfg.newsFeeds) {
    try {
      const feed = await parser.parseURL(url);
      for (const e of feed.items.slice(0, 8)) {
        items.push({ title: e.title || '', source: feed.title || '', published: e.pubDate || '', link: e.link || '' });
      }
    } catch { /* fuente caída: se ignora */ }
  }
  if (items.length) cache = items;
  lastFetch = Date.now();
  fetching = false;
}
function start() { refresh(); }
function latest(n = 10) {
  if (Date.now() - lastFetch > cfg.newsRefreshMs) refresh();   // solo se actualiza cuando se consulta
  return cache.slice(0, n);
}

module.exports = { start, latest };
