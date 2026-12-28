# Hosting Fireslides on your own computer

This runs Fireslides on a computer you own and makes it available at your own domain. A Cloudflare Tunnel connects the two: it is free, encrypts everything, and needs no router or firewall changes. The examples use `songs.example.com`.

The computer must stay on, awake and online for people to join rooms or sync. When it is off, people can still use the songs already on their devices.

## 1. Set up the computer

Install [Node 24 or newer](https://nodejs.org) and [git](https://git-scm.com), then:

```bash
git clone https://github.com/JClement57/fireslides.git
cd fireslides
```

Create a file called `.env` in that folder, using [.env.example](../.env.example) as a guide:

```
PUBLIC_URL=https://songs.example.com
INVITE_CODE=choose-something-to-share-with-your-group
```

Without an `INVITE_CODE`, anyone who finds the site can create an account. People never need it to join a room.

## 2. Bring your existing songs (optional)

On the old computer, in its `fireslides` folder:

```bash
npm run backup
```

Copy the file it names to the new computer as `data/app.db` (create the `data` folder if needed). Do this **before** starting the app there. Then stop using the old copy, because the two will not stay in step.

## 3. Install and start

```bash
npm run update
```

```bash
npm run serve
```

`update` installs the newest release. `serve` runs it, restarts it if it crashes, and makes daily backups. Open http://localhost:3000 on that computer to check it.

## 4. Connect your domain

1. Buy a domain. Buying it from Cloudflare is simplest. If you buy it elsewhere, add it to a free Cloudflare account and follow the steps to point it there.
2. In the Cloudflare dashboard, go to **Networking → Tunnels** and create a tunnel.
3. Choose the computer's operating system, copy the install command it shows, and run it on the computer. The long code in it is a password for your tunnel, so keep it private.
4. In the tunnel's **Routes** tab, add a route, choose **Published application**, and enter `songs.example.com` with the service URL `http://localhost:3000`.
5. Open `https://songs.example.com` on a phone using mobile data.

Cloudflare sometimes renames its menus. Its [current instructions](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) cover the same steps. On Windows, `cloudflared` does not update itself, so update it now and then.

## 5. Start automatically

The tunnel starts with the computer by itself. For Fireslides, use the option for your system. Replace the paths with your own: `pwd` shows the folder and `which node` (or `where node` on Windows) shows where Node is. Also turn off automatic sleep in the computer's power settings.

<details><summary>macOS</summary>

Save as `~/Library/LaunchAgents/fireslides.plist`, then run `launchctl load ~/Library/LaunchAgents/fireslides.plist`. It starts when you log in.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>fireslides</string>
  <key>ProgramArguments</key><array>
    <string>/path/to/node</string><string>scripts/serve.ts</string>
  </array>
  <key>WorkingDirectory</key><string>/path/to/fireslides</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/path/to/fireslides/data/serve.log</string>
  <key>StandardErrorPath</key><string>/path/to/fireslides/data/serve.log</string>
</dict></plist>
```
</details>

<details><summary>Linux</summary>

Save as `/etc/systemd/system/fireslides.service`, then run `sudo systemctl enable --now fireslides`. Its log is in `journalctl -u fireslides`.

```ini
[Unit]
Description=Fireslides
After=network-online.target

[Service]
User=your-user-name
WorkingDirectory=/path/to/fireslides
ExecStart=/path/to/node scripts/serve.ts
Restart=always

[Install]
WantedBy=multi-user.target
```
</details>

<details><summary>Windows</summary>

In Task Scheduler, create a task that runs **At startup** and **whether the user is logged on or not**. Set the program to your `node.exe`, the arguments to `scripts/serve.ts`, and **Start in** to the `fireslides` folder. In Settings, turn off "Stop the task if it runs longer than".
</details>

## Updating

Releases are git tags such as `v1.2.0`. To publish one from the computer you develop on, once the changes are committed and pushed:

```bash
git tag v1.2.0
```

```bash
git push origin v1.2.0
```

Then, on the hosting computer:

```bash
npm run update
```

It builds the new release next to the running one, backs up the database, and switches over in a few seconds. People in a room reconnect by themselves. If the new release does not start, the previous one and its data are put back.

To go to a particular release, including an older one, name it: `npm run update -- v1.1.0`. Songs are never rolled back when you do this. If an older release cannot read the current data, it refuses to start and you stay where you were.

Now and then, run `git pull` and restart `npm run serve` too. That updates the update tool itself.

## Backups

Copies of the database are kept in `data/backups`: one a day for 14 days, and one before each of the last 20 updates. They are on the same disk, so **copy that folder somewhere else regularly**, such as a cloud drive.

To restore one, stop `npm run serve`, delete `data/app.db-wal` and `data/app.db-shm` if they exist, replace `data/app.db` with the backup, and start again. Devices usually send back songs the backup is missing when they next connect, but check.

## Forgotten passwords

There is no reset email. Run this on the hosting computer:

```bash
npm run reset-password -- someone@example.com
```

## On phones

Open the site and add it to the home screen. On iPhones this matters: Safari can clear a site's saved songs if it hasn't been opened for a while.
