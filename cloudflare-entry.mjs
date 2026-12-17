import app from "./index.mjs";
export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === "juanquenga.com") {
      url.hostname = "www.juanquenga.com";
      return Response.redirect(url, 307);
    }
    return app.fetch(request, env, ctx);
  },
};
