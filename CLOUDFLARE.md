# Cloudflare deployment

Run these commands from this directory. The production Worker is `juan-portfolio`. Supply the production build variables from your secret manager or shell before building. Local development values can point a production build at a test backend.

The public build variables are `VITE_POSTHOG_HOST`, `VITE_POSTHOG_KEY`.

```sh
pnpm run build:cf
pnpm run deploy:cf
```

The deploy command preserves existing Worker secrets. When changing a public value, update the corresponding Worker binding and rebuild the client. Verify the live domain after deployment. To roll back the Worker, use `pnpm dlx wrangler@4 rollback --name juan-portfolio`. This leaves DNS and the backend unchanged.
