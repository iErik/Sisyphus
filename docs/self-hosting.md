# Run your own server

<!-- scripts/check-image.sh tries the blocks marked `bash`, `yaml` and `env`, and finds them by the
heading above them. It leaves out the ones without a mark. -->

This guide sets up Sisyphus on a computer of your own, and keeps it running. You type every command in a terminal, in the folder that has `compose.yml`.

- [What you need](#what-you-need)
- [Install](#install)
- [Create the admin account](#create-the-admin-account)
- [Open it to your home network](#open-it-to-your-home-network)
- [Open it to the internet](#open-it-to-the-internet)
- [Send links by email](#send-links-by-email)
- [Back up](#back-up)
- [Update](#update)
- [Move from a copy of the repository](#move-from-a-copy-of-the-repository)
- [Restore a backup](#restore-a-backup)
- [Stop or remove](#stop-or-remove)
- [Settings](#settings)
- [If something goes wrong](#if-something-goes-wrong)

## What you need

You need **Docker**, with Docker Compose. On Linux, use Docker Engine 28 or later: older versions can let others on your network reach ports that are only meant for your own machine.

## Install

### Get the file

Make a folder for Sisyphus and go into it. Then download `compose.yml`, which tells Docker what to run:

```
mkdir sisyphus
cd sisyphus
curl --fail --location --remote-name https://github.com/iErik/Sisyphus/releases/latest/download/compose.yml
```

It's the only file you need. Your settings and backups go into the same folder.

### Write the settings

This writes a file called `.env`, with a random password and a random secret. If the file already exists, the command changes nothing and says so:

```bash
(umask 077; set -C; secret() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }; printf 'PUBLIC_URL=http://localhost:3000\nDATABASE_PASSWORD=%s\nAUTH_SECRET=%s\n' "$(secret)" "$(secret)" > .env)
```

Keep `.env` private, and don't lose it. It holds the secrets that protect your database and everyone's sign-in.

### Start Sisyphus

This downloads Sisyphus, and starts it together with its database. The first time can take a few minutes:

```bash
docker compose up --detach --wait
```

At the end, you should see `Healthy` next to both containers. If not, see [If something goes wrong](#if-something-goes-wrong).

Sisyphus now also starts by itself when Docker does, such as after a reboot.

## Create the admin account

**Do this before you open the server to anyone else.** Whoever opens a new server first becomes its admin. That's why only your own machine can reach it at first.

Open http://localhost:3000, and create your account.

If the server is another computer, such as a rented one, run this on your own computer first. Replace `you@server` with what you use to connect to it:

```
ssh -L 3000:localhost:3000 you@server
```

While that's open, http://localhost:3000 on your own computer leads to the server.

## Open it to your home network

Skip this if you want people to reach Sisyphus over the internet.

Open `.env` in a text editor. Change `PUBLIC_URL` and add `LISTEN_ADDRESS`, with your server's own address instead of `192.168.1.20`:

```
PUBLIC_URL=http://192.168.1.20:3000
LISTEN_ADDRESS=0.0.0.0
```

- `PUBLIC_URL` is the address that people type in their browser. It has to match exactly, because Sisyphus refuses to sign people in from any other address.
- `LISTEN_ADDRESS=0.0.0.0` lets other machines connect.

Then start Sisyphus again, with the same command as [before](#start-sisyphus). Everyone has to sign in at the new address.

This way has two limits:

- **Nothing is encrypted.** Others on the network could read passwords, so only do this on a network you trust.
- **Many open tabs can stall.** Over plain HTTP, a browser opens only a few connections to one server. Each tab that waits for live updates keeps one, so with many tabs, the others have to wait. HTTPS, as set up below, doesn't have this problem.

## Open it to the internet

For this, Sisyphus needs HTTPS, which encrypts everything. [Caddy](https://caddyserver.com) does that: it stands in front of Sisyphus, and gets and renews the certificate by itself. It also uses HTTP/2, where all tabs share one connection.

This is meant for a Linux server. With Docker Desktop, on a Mac or Windows, all visitors may look like the same one, and then share one limit on sign-in attempts.

You need:

- A name for your server, such as `sisyphus.example.com`, that leads to the server's address. You set that where you registered the domain.
- Ports 80 and 443 open to the internet, and not used by anything else on the server.
- Your [admin account](#create-the-admin-account), so that nobody else can create it.

### Add Caddy

In `.env`, change `PUBLIC_URL` to the new address. Remove `LISTEN_ADDRESS` if you added it, so that people can only come in through Caddy:

```
PUBLIC_URL=https://sisyphus.example.com
```

Next to `compose.yml`, create a file called `compose.override.yml` with the text below. Docker Compose finds it by itself. You don't have to change anything in it:

```yaml
services:
  app:
    environment:
      # Caddy's address, which it has below. Sisyphus believes only Caddy about who a visitor is.
      TRUSTED_PROXIES: 10.213.64.2
    networks: [default, proxy]

  caddy:
    image: caddy:2
    restart: unless-stopped
    ports:
      - 80:80
      - 443:443
      - 443:443/udp
    networks:
      proxy:
        ipv4_address: 10.213.64.2
    configs:
      - source: caddyfile
        target: /etc/caddy/Caddyfile
    volumes:
      - caddy:/data

configs:
  caddyfile:
    content: |
      ${PUBLIC_URL} {
        encode
        # Over IPv4, because that's the address Sisyphus knows Caddy by.
        reverse_proxy tcp4/app:3000
      }

networks:
  proxy:
    # Without this, all visitors with an IPv6 address would look like the same one.
    enable_ipv6: true
    ipam:
      config:
        # The others get addresses from the second half, so that nobody takes Caddy's.
        - subnet: 10.213.64.0/24
          ip_range: 10.213.64.128/25

volumes:
  # Keeps the certificate.
  caddy:
```

Then start Sisyphus again, with the same command as [before](#start-sisyphus). Open your new address: the browser should show Sisyphus, with a secure connection. Everyone has to sign in at the new address.

If the page doesn't open, `docker compose logs caddy` says what went wrong. Most often, the name doesn't lead to the server yet, or a firewall blocks port 80 or 443.

**Don't add other addresses to `TRUSTED_PROXIES`,** and above all not the one of Docker's own gateway. Whoever connects from a listed address can pretend to be any visitor, and so get around the limit on sign-in attempts.

## Send links by email

You can skip this. Admins can always copy invite and reset links, and send them in any way they like. With a mail server, they can also email them from Sisyphus.

You need a mail server that accepts email from programs. Most mail providers have one, and call it SMTP. Look up its name, its port and your login. Some providers want a separate password for programs, often called an app password.

Add these lines to `.env`, with your own values:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=sisyphus@example.com
SMTP_PASSWORD='pa$word'
SMTP_FROM=sisyphus@example.com
```

- **Keep the single quotes around the password.** Without them, a password with a `$`, or with a space before a `#`, gets cut short. If the password itself has a single quote, write `\'` for it.
- `SMTP_FROM` is the address that the emails come from. Your provider has to allow it for your login.
- `SMTP_PORT` is 587 or 465 with most providers. Sisyphus encrypts the connection on every port, and checks the mail server's certificate.

Then start Sisyphus again, with the same command as [before](#start-sisyphus). Wait 15 seconds, and look at what it said:

```
docker compose logs --tail 50 app
```

A line with `Can't send email` ends with the reason. `Invalid login`, for example, means that the user or password is wrong, or that the quotes are missing.

If there's no such line, it works so far. Now invite yourself: reload the members page, create an invite, type your address under the link and press "Send". If the email doesn't arrive, look in the spam folder.

Each link can be emailed once, and each admin can send 20 emails an hour.

### Use a mail server on the same machine

In `SMTP_HOST`, put the machine's own address in your network, such as `192.168.1.20`. With Docker Desktop, use `host.docker.internal`. `localhost` doesn't work, because there it means the container. The mail server also has to accept connections from Docker's networks.

If it can't encrypt, or has no certificate for that address, add `SMTP_ENCRYPTION=off`. **Never do that for a mail server on another machine:** others on the way could read the password and the links.

## Back up

You can do this while people use Sisyphus. The first command saves the database, and the second one the attachments. Run them one at a time:

```bash
(umask 077; docker compose exec -T database pg_dump --username sisyphus --format custom sisyphus > "database-$(date +%F-%H%M).dump")
```

```bash
(umask 077; docker compose exec -T app tar -c -C /data attachments > "attachments-$(date +%F-%H%M).tar")
```

You now have two new files, with the date and time in their names. Look at their sizes with `ls -l`. **A size of 0 means that the backup failed.**

- **Copy both files to another machine.** They don't help if they're lost together with the server.
- **Keep them private.** They hold everything in Sisyphus, with everyone's email and a scrambled form of their password.
- **Keep a copy of `.env` too, but in another place**, such as a password manager. Together with a backup, it gives away more than either alone. If you have a `compose.override.yml`, keep a copy of it as well.

## Update

**Back up first**, as described [above](#back-up). An update can change the database, and that can't be undone.

Also write down which version you have now, in case you want to go back. The menu behind your initials shows it.

Download the new `compose.yml`, because it can have new settings. Then get the new version and start it, together with updates for the database server and Caddy:

```
curl --fail --location --remote-name https://github.com/iErik/Sisyphus/releases/latest/download/compose.yml
docker compose up --pull always --detach --wait
```

As after installing, you should see `Healthy` at the end. People stay signed in.

If you've changed `compose.yml` yourself, the download replaces your changes. Put them in `compose.override.yml` instead, which stays as it is.

### Choose a version

Sisyphus only updates when you run the commands above, and then to the newest version. To get another one, add it to `.env`, with a version from [the list of releases](https://github.com/iErik/Sisyphus/releases):

```
SISYPHUS_VERSION=0.1.0
```

**If it's older than the one you have, stop here** and follow [Go back to an older version](#go-back-to-an-older-version) instead.

Otherwise, download the `compose.yml` of that version, with the same number after the `v`, and start it:

```
curl --fail --location --remote-name https://github.com/iErik/Sisyphus/releases/download/v0.1.0/compose.yml
docker compose up --pull always --detach --wait
```

From then on, you stay on that version. To get the newest one again, remove the line from `.env` and [update](#update).

### Go back to an older version

Always restore the backup from before the update too. An older version refuses to start if a newer one changed the database, and says so in the log.

You can only make a new backup while Sisyphus runs. So if the older version already refused to start, first [choose](#choose-a-version) the newer one again.

Then put the version you wrote down in `.env`, and download its `compose.yml`, with the `curl` command under [Choose a version](#choose-a-version). Don't start it yet: [restore the backup](#restore-a-backup), which also starts it at the end.

## Move from a copy of the repository

Skip this if you installed Sisyphus with the steps above. Before version 0.1.0, it was built from a copy of the repository. Your data isn't in that folder, so you can move without losing any:

1. [Back up](#back-up) in the old folder, and copy the backup to another place.
2. [Get the file](#get-the-file) in a new folder.
3. Copy `.env` from the old folder into the new one, and `compose.override.yml` if you have one.
4. [Start Sisyphus](#start-sisyphus) in the new folder. It takes the place of the old one, with the same data.

If it doesn't start, and the log says that a newer version changed the database, your copy is newer than the latest release. Start it in the old folder again, with `docker compose up --build --detach --wait`, and move after the next release. Until then, don't run `git pull` there.

Once everything works, you can delete the old folder.

## Restore a backup

**This brings everything back to the moment of the backup.** What people did since then is gone. Old passwords work again. So do invites and reset links that were revoked since then, and devices that were signed out, unless they've expired.

You need the same version of Sisyphus as when you made the backup, or a newer one.

### Prepare

On a new machine, first install [Docker](#what-you-need) and [get the file](#get-the-file). Then copy your `.env` into the folder, and `compose.override.yml` if you had one. If you lost `.env`, [write a new one](#write-the-settings): everyone then has to sign in again.

On a machine that already runs Sisyphus, first [make a new backup](#back-up). The steps below delete what's there now.

Copy the two files that you want to restore into the folder, under these names. Use the names of your own files:

```
cp database-2026-12-27-1830.dump database.dump
cp attachments-2026-12-27-1830.tar attachments.tar
```

Then check that neither is empty. This has to say `Both files are there`:

```bash
test -s database.dump && test -s attachments.tar && echo "Both files are there"
```

### Check the backup

Start the database, if it isn't running yet:

```bash
docker compose up --detach --wait database
```

Then read both files from start to end, without changing anything. Each command has to say that its file is complete. If one doesn't, that file is damaged: use another backup.

```bash
docker compose exec -T database pg_restore --file /dev/null < database.dump && echo "The database file is complete"
```

```bash
docker compose run --rm --no-deps -T app tar -t < attachments.tar > /dev/null && echo "The attachments file is complete"
```

### Put the backup back

Run these one at a time. If one shows an error, stop there.

Stop Sisyphus, but not its database:

```bash
docker compose stop app
```

**Delete the current database**, and create an empty one:

```bash
docker compose exec -T database dropdb --username sisyphus --if-exists sisyphus
```

```bash
docker compose exec -T database createdb --username sisyphus sisyphus
```

Fill it with the backup. This shows nothing if it works. If it shows an error, the new database is still empty. You can then copy another backup to `database.dump` and run only this command again:

```bash
docker compose exec -T database pg_restore --username sisyphus --dbname sisyphus --single-transaction < database.dump
```

Delete the current attachments, and bring back the ones from the backup:

```bash
docker compose run --rm --no-deps -T app sh -c 'find /data/attachments -mindepth 1 -delete && tar -x -C /data' < attachments.tar
```

Start Sisyphus. If it's newer than the backup, it updates the database now:

```bash
docker compose up --detach --wait
```

Now sign in, with the password you had when you made the backup.

## Let someone back in

Someone who forgot their password can ask an admin for a reset link. If no admin can sign in, create one here, on the server, while Sisyphus runs. Replace the email with the one of the account:

```bash
docker compose exec app node packages/backend/src/reset-links/create-reset-link.ts ada@example.com
```

Open the link in a browser and choose a new password. The link works once, for 24 hours, and until a newer one replaces it. The old password keeps working until there's a new one. Whoever has the link can get into the account, so only give it to the person whose account it is.

## Stop or remove

### Stop

This stops Sisyphus and keeps all its data. To start it again, use the same command as [before](#start-sisyphus):

```bash
docker compose down
```

### Remove

**This deletes all accounts and everything else in Sisyphus, for good.** If you may want it back one day, [make a backup](#back-up) first, and keep it outside this folder:

```bash
docker compose down --volumes
```

After that, you can delete the folder. The programs that Docker downloaded are still there. `docker image ls` lists them, and `docker image rm` with a name and version deletes one, such as `docker image rm ghcr.io/ierik/sisyphus:latest`.

## Settings

These are in `.env`. After changing one, start Sisyphus again with the same command as [before](#start-sisyphus).

| Setting | What it does |
| --- | --- |
| `PUBLIC_URL` | The address where people open Sisyphus, without anything after the name and the port. |
| `DATABASE_PASSWORD` | The password between Sisyphus and its database. The database keeps the one it was created with, so don't change it. |
| `AUTH_SECRET` | Protects sign-ins. Changing it signs everyone out. |
| `LISTEN_ADDRESS` | Who can connect: only this machine (`127.0.0.1`, the default) or others too (`0.0.0.0`). |
| `LISTEN_PORT` | The port, 3000 by default. Without Caddy, change it in `PUBLIC_URL` too. |
| `SISYPHUS_VERSION` | The version to run, if not the newest. See [Choose a version](#choose-a-version). |
| `SOURCE_URL` | Where the link "Source code" leads. If you run a modified version, add it with the address of your own code, because the license asks you to offer that code. |
| `SMTP_HOST`, `SMTP_PORT` | The [mail server](#send-links-by-email), and its port, 587 by default. |
| `SMTP_USER`, `SMTP_PASSWORD` | The login for the mail server. Leave out both if it needs none. |
| `SMTP_FROM` | The address that emails come from. |
| `SMTP_ENCRYPTION` | `on` by default. `off` is only for a mail server on the same machine. |

- If a value has a `$` in it, put single quotes around the value: `'pa$word'`. Otherwise, what follows the `$` gets lost.
- Sisyphus runs in a container. There, `localhost` means the container itself, not your server.

## If something goes wrong

To see whether everything runs, and what Sisyphus last said:

```
docker compose ps --all
docker compose logs --tail 50 app
```

- **`password authentication failed`:** the password in `.env` isn't the one that the database was created with. Put the old `.env` back. If you lost it, this gives the database the password from the new one. Then start Sisyphus again:

  ```
  echo "alter user sisyphus password :'password'" | docker compose exec -T database sh -c 'psql --username sisyphus --set password="$POSTGRES_PASSWORD"'
  ```

- **`Can't send email`:** Sisyphus runs, but can't use the mail server. The line ends with the reason. Compare your settings with [Send links by email](#send-links-by-email). Until it works, admins can still copy the links.
- **A message that networks overlap:** another Docker network on your server uses the same addresses as the one for Caddy. In `compose.override.yml`, replace `10.213.64` everywhere with something else, such as `10.213.65`.
- **The disk fills up:** Docker keeps the old versions of Sisyphus after updates. `docker image prune` deletes all images on the machine that have no name and that nothing uses, also those of other programs. A version that you [chose](#choose-a-version) keeps its name, so delete it with `docker image rm ghcr.io/ierik/sisyphus:0.1.0`, with its own number.
