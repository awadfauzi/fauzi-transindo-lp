const styles = `
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; color: #142342; background: #f3f5fa; font: 1rem/1.55 system-ui, sans-serif; }
  main { min-height: 100svh; display: grid; grid-template-columns: minmax(270px, 2fr) 3fr; }
  .brand { display: grid; align-content: center; gap: 1.25rem; padding: clamp(2rem, 6vw, 6rem);
    color: #fff; background: #111e40; }
  .mark { width: 3rem; height: .3rem; border-radius: 1rem; background: #ff8b42; }
  .brand p { margin: 0; font-size: clamp(1.5rem, 4vw, 2.45rem); font-weight: 750; letter-spacing: -.04em; }
  .content { display: grid; align-content: center; justify-items: center; padding: clamp(1.25rem, 5vw, 4rem); }
  .panel { width: min(100%, 28rem); padding: clamp(1.4rem, 4vw, 2.6rem); background: #fff;
    border: 1px solid #dce3ee; border-radius: 1.3rem; box-shadow: 0 14px 45px #14234212; }
  h1 { margin: 0; font-size: clamp(1.65rem, 4vw, 2rem); letter-spacing: -.035em; }
  .intro { color: #4c5b73; margin: .45rem 0 1.5rem; }
  label { display: block; margin-top: 1rem; margin-bottom: .35rem; font-weight: 650; }
  input, button { width: 100%; min-height: 3rem; font: inherit; border-radius: .65rem; }
  input { border: 1px solid #a8b6ca; background: #fcfdff; color: #142342; padding: .65rem .8rem; }
  button { margin-top: 1.5rem; border: none; background: #ff8b42; color: #18213c;
    font-weight: 750; padding: .65rem 1rem; cursor: pointer; }
  button:hover { background: #ff9f61; }
  :focus-visible { outline: 3px solid #2458ab; outline-offset: 3px; }
  .notice { padding: .75rem; margin: .8rem 0; background: #fff1e8; color: #782e0d;
    border: 1px solid #edbd9e; border-radius: .6rem; }
  @media (max-width: 650px) {
    main { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
    .brand { padding: 1.65rem 1.25rem; gap: .6rem; }
    .content { align-content: start; }
  }
`;

export function renderAdminPage(nonce: string, message?: string): string {
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Masuk admin · Fauzi Transindo</title>
  <style nonce="${nonce}">${styles}</style>
</head>
<body>
  <main>
    <div class="brand"><span class="mark" aria-hidden="true"></span><p>Fauzi Transindo</p></div>
    <div class="content">
      <section class="panel" aria-labelledby="title">
        <h1 id="title">Masuk admin</h1>
        <p class="intro">Masuk dengan akun pemilik untuk membuka area admin.</p>
        ${message ? `<p class="notice" role="alert">${message}</p>` : ""}
        <form action="/admin/login" method="post">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="username" maxlength="254" required>
          <label for="password">Kata sandi</label>
          <input id="password" name="password" type="password" autocomplete="current-password" maxlength="43" required>
          <button type="submit">Masuk</button>
        </form>
      </section>
    </div>
  </main>
</body>
</html>`;
}
