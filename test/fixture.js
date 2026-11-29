// A tiny stand-in web app mirroring the OpsBridge pages QualityGate's journeys drive:
// landing with a Sign in button, login form, dashboard, customers, tickets, ticket detail.
const http = require('node:http');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = b => `<!doctype html><meta charset=utf-8><title>Fixture</title><body style="font:18px sans-serif;padding:40px">${b}`;
const nav = `<header><nav><button onclick="location.href='/dashboard'">Dashboard</button><button onclick="location.href='/tickets'">Tickets</button><button onclick="location.href='/customers'">Customers</button></nav></header>`;
const loginForm = (msg = '') => `<form class="login-card" method="post" action="/login"><h1>Fixture</h1>${msg}<label>Email<input name="email"></label><label>Password<input type="password" name="password"></label><button type="submit">Sign in</button></form>`;

function start(port = 0) {
  const customers = [{ name: 'Acme Corp', company: 'Acme Corp', email: 'acme@example.com' }];
  const tickets = [];
  let nextId = 1;
  const srv = http.createServer(async (q, s) => {
    const html = (code, b) => { s.writeHead(code, { 'Content-Type': 'text/html' }); s.end(page(b)); };
    const body = async () => { let b = ''; for await (const c of q) b += c; return new URLSearchParams(b); };
    if (q.method === 'POST' && q.url === '/login') {
      const p = await body();
      if (p.get('email') === 'demo@x.test' && p.get('password') === 's3cret-pw') { s.writeHead(302, { Location: '/dashboard', 'Set-Cookie': 'fixture_auth=1; Path=/' }); return s.end(); }
      return html(401, '<h1>Invalid email or password</h1>' + loginForm());
    }
    if (q.url === '/login') return html(200, loginForm());
    if (q.url === '/dashboard') return html(200, nav + `<main><div class="kpi"><span>0</span>Open tickets</div><h3>Workload by team member</h3></main>`);
    if (q.method === 'POST' && q.url === '/customers') {
      const p = await body();
      customers.push({ name: p.get('name'), company: p.get('company'), email: p.get('email') });
      s.writeHead(302, { Location: '/customers' }); return s.end();
    }
    if (q.url === '/customers') return html(200, nav + `<main><h3>Customers</h3><ul class="list">${customers.map(c => `<li>${esc(c.name)} — ${esc(c.company)} (${esc(c.email)})</li>`).join('')}</ul><form class="card" method="post" action="/customers"><h3>Add customer</h3><label>Name<input name="name"></label><label>Company<input name="company"></label><label>Email<input name="email"></label><button type="submit">Add customer</button></form></main>`);
    if (q.method === 'POST' && q.url === '/tickets') {
      const p = await body();
      tickets.push({ id: nextId++, title: p.get('title'), description: p.get('description'), category: p.get('category'), priority: p.get('priority') || 'medium', status: 'open', assignee: 3, history: [{ action: 'created', old: '', next: 'open', note: `Ticket created for ${p.get('customer')}` }] });
      s.writeHead(302, { Location: '/tickets' }); return s.end();
    }
    if (q.url === '/tickets') return html(200, nav + `<main><table><tbody>${tickets.map(t => `<tr onclick="location.href='/tickets/${t.id}'"><td>#${t.id}</td><td>${esc(t.title)}</td><td>${t.status}</td><td>${t.priority}</td><td>on_track</td><td>${t.assignee}</td></tr>`).join('')}</tbody></table><form class="card" method="post" action="/tickets"><h3>New ticket</h3><label>Customer<select name="customer">${customers.map(c => `<option>${esc(c.name)} (${esc(c.company)})</option>`).join('')}</select></label><label>Title<input name="title"></label><label>Description<textarea name="description"></textarea></label><label>Category<input name="category"></label><label>Priority<select name="priority"><option>low</option><option selected>medium</option><option>high</option><option>urgent</option></select></label><button type="submit">Create ticket</button></form></main>`);
    const sm = /^\/tickets\/(\d+)\/status$/.exec(q.url || '');
    if (q.method === 'POST' && sm) {
      const t = tickets.find(x => x.id === Number(sm[1]));
      const p = await body();
      if (t && p.get('status')) { t.history.push({ action: 'status_change', old: t.status, next: p.get('status') }); t.status = p.get('status'); }
      s.writeHead(302, { Location: `/tickets/${sm[1]}` }); return s.end();
    }
    const m = /^\/tickets\/(\d+)$/.exec(q.url || '');
    if (m) {
      const t = tickets.find(x => x.id === Number(m[1]));
      if (!t) return html(404, '<h1>Not found</h1>');
      return html(200, nav + `<main><button onclick="location.href='/tickets'">← Back to tickets</button><h2>#${t.id} — ${esc(t.title)}</h2><p>Status: ${t.status} · Priority: ${t.priority} · Category: ${esc(t.category)}</p><form class="row" method="post" action="/tickets/${t.id}/status"><select name="status"><option value="">Change status…</option>${['in_progress', 'waiting_customer', 'resolved', 'closed'].filter(x => x !== t.status).map(x => `<option>${x}</option>`).join('')}</select><button>Apply</button></form><h3>Comments</h3><ul class="list"></ul><h3>History</h3><ul class="list">${t.history.map(h => `<li>— ${h.action}: ${h.old} → ${h.next}${h.note ? ` (${esc(h.note)})` : ''}</li>`).join('')}</ul></main>`);
    }
    // Like the real app, / shows the dashboard (with nav) once signed in, else the landing page.
    if (q.url === '/') return (q.headers.cookie || '').includes('fixture_auth=1')
      ? html(200, nav + `<main><div class="kpi"><span>0</span>Open tickets</div><h3>Workload by team member</h3></main>`)
      : html(200, `<h1>Fixture app</h1><button onclick="location.href='/dashboard'">Launch live demo</button><button class="button-secondary" onclick="location.href='/login'">Sign in</button>`);
    html(404, '<h1>Not found</h1>');
  });
  return new Promise(r => srv.listen(port, () => r(srv)));
}
module.exports = { start };
if (require.main === module) start(process.env.PORT || 4001).then(() => console.log('fixture up'));
