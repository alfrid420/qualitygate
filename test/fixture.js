// A tiny stand-in web app (login, customers) used to test QualityGate's own browser runner.
const http = require('node:http');
const page = b => `<!doctype html><meta charset=utf-8><title>Fixture</title><body style="font:18px sans-serif;padding:40px">${b}`;
function start(port = 0) {
  const srv = http.createServer(async (q, s) => {
    const html = (code, b) => { s.writeHead(code, { 'Content-Type': 'text/html' }); s.end(page(b)); };
    if (q.method === 'POST' && q.url === '/login') { let b = ''; for await (const c of q) b += c; const p = new URLSearchParams(b);
      if (p.get('email') === 'demo@x.test' && p.get('password') === 's3cret-pw') { s.writeHead(302, { Location: '/customers' }); return s.end(); } return html(401, '<h1>Invalid email or password</h1><form method=post action=/login><input type=email name=email><input type=password name=password><button type=submit>Sign in</button></form>'); }
    if (q.url === '/login') return html(200, '<h1>Sign in</h1><form method=post action=/login><input type=email name=email><input type=password name=password><button type=submit>Sign in</button></form>');
    if (q.url === '/customers') return html(200, '<h1>Customers</h1><table><tr><td>Acme Corp</td></tr></table>');
    if (q.url === '/') return html(200, '<h1>Fixture app</h1>');
    html(404, '<h1>Not found</h1>');
  });
  return new Promise(r => srv.listen(port, () => r(srv)));
}
module.exports = { start };
if (require.main === module) start(process.env.PORT || 4001).then(() => console.log('fixture up'));
