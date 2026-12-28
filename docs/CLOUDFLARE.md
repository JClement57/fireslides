# Running Fireslides on Cloudflare for free

This hosts everything on Cloudflare's free Workers plan, so no computer of yours needs to stay on. You get an address such as `https://fireslides.your-name.workers.dev`. A domain is optional.

You run these commands on any computer with [Node 24 or newer](https://nodejs.org), [git](https://git-scm.com) and this project. The computer is only needed to put new versions online.

## Put it online

1. Create a free [Cloudflare account](https://dash.cloudflare.com/sign-up).
2. In the dashboard, open **Workers & Pages** once and choose your `workers.dev` name. It becomes part of the address.
3. In the `fireslides` folder, connect the account. A browser page asks you to allow it:

```bash
npm ci
```

```bash
npx wrangler login
```

4. Put it online:

```bash
npm run cloud -- deploy
```

A brand-new address can take a few minutes to start working while Cloudflare issues its security certificate.

The first time, this creates two secrets and saves them in `.env`, which git ignores:

- `INVITE_CODE`: people need it to create an account, but not to join a room. Share it with your group. To choose your own, change it in `.env` and deploy again.
- `ADMIN_KEY`: gives full access to the site's data. **Never share it.** If you use another computer to manage the site, copy `.env` there.

5. To copy the accounts and songs from this computer, passwords included:

```bash
npm run cloud -- move
```

Then use only the online address. The two copies do not stay in step.

## Updating

Tag a release and push the tag, as described in [HOSTING.md](HOSTING.md#updating). Then:

```bash
npm run cloud -- update
```

This saves a backup, builds the newest release and puts it online. If it does not start, the previous version is put back. To go to a particular release, name it: `npm run cloud -- update v1.1.0`. Songs and accounts stay as they are. People in a room reconnect by themselves.

## Backups

```bash
npm run cloud -- backup
```

This saves everything to `data/backups` as an ordinary database file. It is not automatic, apart from the backup before each update, so run it now and then. To put one back:

```bash
npm run cloud -- restore data/backups/FILE.db
```

## Forgotten passwords

```bash
npm run cloud -- reset-password someone@example.com
```

## Your own domain (optional)

Add the domain to the same Cloudflare account. Then open the `fireslides` Worker in the dashboard and add it as a custom domain under **Settings → Domains & Routes**. The old address keeps working, but people need to sign in again at the new one.

## A second site, or someone else's account

One folder can manage several separate sites. Each has its own accounts, songs and invite code. To add one called `family`:

1. Sign in to its Cloudflare account under a name of its own. On the page that opens, choose that account:

```bash
npx wrangler auth create family
```

2. Make a file called `.env.family`. `CLOUD_DOMAIN` is optional, and must belong to a domain in that account:

```
CLOUD_PROFILE=family
CLOUDFLARE_ACCOUNT_ID=the account's ID
CLOUD_DOMAIN=songs.example.com
```

3. Put `SITE=family` before any of the commands above:

```bash
SITE=family npm run cloud -- deploy
```

In someone else's account you need the **Workers Admin** role for the first deployment, and **Workers Routes Write** for the domain.

## Limits of the free plan

[Cloudflare's daily limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) reset at midnight UTC. The app runs as a single instance, which stays within the running-time limit even if it is used all day. The others are 100,000 requests, 5 million database rows read and 100,000 rows written, far more than a worship night needs. If a limit is reached, the site stops until the reset, but songs already on people's devices still work.
