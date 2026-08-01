const offlinePage = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Site unavailable</title>
    <style>
      :root { color-scheme: light; font-family: ui-sans-serif, system-ui, sans-serif; }
      body { display: grid; min-height: 100vh; margin: 0; place-items: center; background: #f4f3ed; color: #17343a; }
      main { width: min(520px, calc(100% - 48px)); text-align: center; }
      span { display: inline-grid; width: 48px; height: 48px; place-items: center; border-radius: 15px; background: #12363a; color: white; font-size: 22px; }
      h1 { margin: 22px 0 10px; font-size: clamp(34px, 8vw, 52px); letter-spacing: -0.055em; line-height: 1; }
      p { margin: 0; color: #6f807f; font-size: 15px; line-height: 1.6; }
    </style>
  </head>
  <body>
    <main>
      <span aria-hidden="true">N</span>
      <h1>This site is offline.</h1>
      <p>The Nursai pilot is no longer available.</p>
    </main>
  </body>
</html>`;

const worker = {
  async fetch(): Promise<Response> {
    return new Response(offlinePage, {
      status: 410,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  },
};

export default worker;
