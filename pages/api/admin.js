import { kv } from "@vercel/kv";

const ADMIN_PASS = process.env.ADMIN_PASS || "admin123";
const COOKIE_NAME = "__adm1n";

function parseCookies(req) {
  const cookies = {};
  (req.headers.cookie || "").split(";").forEach((part) => {
    const [k, ...v] = part.trim().split("=");
    if (k) cookies[k] = decodeURIComponent(v.join("="));
  });
  return cookies;
}

function isLoggedIn(req) {
  return parseCookies(req)[COOKIE_NAME] === "1";
}

function normalizeSlug(input) {
  return String(input || "").trim().replace(/^\/+|\/+$/g, "").replace(/\s+/g, "-").toLowerCase();
}

function isValidSlug(slug) {
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(slug);
}

function isValidTarget(target) {
  try {
    const u = new URL(target);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch { return false; }
}

function loginPage(res, msg = "") {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(`<!DOCTYPE html>
<html><head><title>Login</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f3f4f6}
.box{background:#fff;padding:2rem;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.1);width:300px}
h2{margin:0 0 1rem}input{width:100%;padding:.5rem;margin:.5rem 0 1rem;box-sizing:border-box;border:1px solid #d1d5db;border-radius:4px}
button{width:100%;padding:.6rem;background:#2563eb;color:#fff;border:none;border-radius:4px;cursor:pointer}
.err{color:red;font-size:.9rem}</style></head>
<body><div class="box"><h2>Admin Login</h2>
${msg ? `<p class="err">${msg}</p>` : ""}
<form method="POST"><input type="hidden" name="action" value="login">
<input type="password" name="password" placeholder="Password" autofocus>
<button type="submit">Login</button></form></div></body></html>`);
}

async function listSlugs() {
  const keys = [];
  let cursor = 0;
  // scan semua key redir:*
  const all = await kv.keys("redir:*");
  return all;
}

async function adminPage(res, msg = "", msgType = "info") {
  const allKeys = await kv.keys("redir:*");
  const items = await Promise.all(
    allKeys.map(async (key) => {
      const slug = key.replace("redir:", "");
      const val = await kv.get(key);
      return { slug, val };
    })
  );
  items.sort((a, b) => a.slug.localeCompare(b.slug));

  const rows = items.map(({ slug, val }) => {
    const v = val || {};
    const type = v.type || "single";
    const display = type === "random"
      ? `[random: ${(v.targets || []).length} URLs]`
      : (v.target || String(val));
    return `<tr>
      <td><code>/${slug}</code></td>
      <td style="word-break:break-all">${display}</td>
      <td>
        <form method="POST" style="display:inline">
          <input type="hidden" name="action" value="delete">
          <input type="hidden" name="slug" value="${slug}">
          <button type="submit" onclick="return confirm('Hapus /${slug}?')" 
            style="background:#dc2626;color:#fff;border:none;padding:.3rem .6rem;border-radius:4px;cursor:pointer">Hapus</button>
        </form>
      </td>
    </tr>`;
  }).join("");

  const msgHtml = msg
    ? `<div style="padding:.75rem;margin-bottom:1rem;border-radius:6px;background:${msgType === "success" ? "#d1fae5" : "#fee2e2"};color:${msgType === "success" ? "#065f46" : "#991b1b"}">${msg}</div>`
    : "";

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(`<!DOCTYPE html>
<html><head><title>Admin Redirect</title>
<style>
body{font-family:sans-serif;padding:2rem;max-width:900px;margin:0 auto;background:#f9fafb}
h1{margin:0 0 1.5rem}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.1)}
th,td{padding:.75rem 1rem;text-align:left;border-bottom:1px solid #e5e7eb}
th{background:#f3f4f6;font-weight:600}
.card{background:#fff;padding:1.5rem;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,.1);margin-bottom:1.5rem}
input[type=text]{padding:.5rem;border:1px solid #d1d5db;border-radius:4px;margin-right:.5rem;width:200px}
button.add{background:#2563eb;color:#fff;border:none;padding:.5rem 1rem;border-radius:4px;cursor:pointer}
.logout{float:right;color:#6b7280;text-decoration:none;font-size:.9rem}
</style></head>
<body>
<h1>Admin Redirect <a href="?logout=1" class="logout">Logout</a></h1>
${msgHtml}

<div class="card">
  <h3 style="margin:0 0 1rem">Tambah Redirect</h3>
  <form method="POST">
    <input type="hidden" name="action" value="add">
    <input type="text" name="slug" placeholder="slug (cth: menu)" required>
    <input type="text" name="target" placeholder="https://target.com/..." required style="width:350px">
    <button type="submit" class="add">Tambah</button>
  </form>
</div>

<div class="card">
  <h3 style="margin:0 0 1rem">Daftar Slug (${items.length})</h3>
  ${items.length === 0 ? "<p style='color:#6b7280'>Belum ada slug.</p>" : `
  <table>
    <thead><tr><th>Slug</th><th>Target</th><th>Aksi</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`}
</div>
</body></html>`);
}

export default async function handler(req, res) {
  const { query } = req;

  // Logout
  if (query.logout === "1") {
    res.setHeader("Set-Cookie", `${COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict`);
    return res.redirect(302, "/api/admin");
  }

  // Cek login
  if (!isLoggedIn(req)) {
    if (req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = new URLSearchParams(Buffer.concat(chunks).toString());
      const pass = body.get("password") || "";
      if (pass === ADMIN_PASS) {
        res.setHeader("Set-Cookie", `${COOKIE_NAME}=1; Max-Age=86400; Path=/; HttpOnly; SameSite=Strict`);
        return res.redirect(302, "/api/admin");
      }
      return loginPage(res, "Password salah!");
    }
    return loginPage(res);
  }

  // POST actions
  if (req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = new URLSearchParams(Buffer.concat(chunks).toString());
    const action = body.get("action") || "";

    if (action === "add") {
      const slug = normalizeSlug(body.get("slug") || "");
      const target = (body.get("target") || "").trim();

      if (!isValidSlug(slug)) return adminPage(res, "Slug tidak valid.", "error");
      if (!isValidTarget(target)) return adminPage(res, "Target URL tidak valid.", "error");

      await kv.set("redir:" + slug, { type: "single", target });
      return adminPage(res, `Slug /${slug} berhasil ditambahkan!`, "success");
    }

    if (action === "delete") {
      const slug = normalizeSlug(body.get("slug") || "");
      await kv.del("redir:" + slug);
      return adminPage(res, `Slug /${slug} dihapus.`, "success");
    }
  }

  return adminPage(res);
}