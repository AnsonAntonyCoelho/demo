const redirects = new Map([
  ["/", "/login/"],
  ["/login.html", "/login/"],
  ["/index.html", "/homepage/"],
  ["/devices.html", "/homepage/devices.html"],
  ["/product.html", "/productinfopage/"]
]);

export function redirectPage(req, res) {
  const url = new URL(req.url, "http://localhost");
  const destination = redirects.get(url.pathname);
  if (!destination) return false;
  res.writeHead(302, { Location: destination + url.search }).end();
  return true;
}
