# Sisyphus

A self-hostable issue tracker with a web interface and a desktop app. It's in early development and can't be used yet.

## Development

[Nix](https://nixos.org/download/) provides the development tools, including Node, pnpm and Rust. You don't need to install any of them yourself.

### What to install

- Git
- Nix, with [flakes enabled](#enable-flakes)
- Docker
- [direnv](https://direnv.net/) 2.29 or later (optional), to load the tools automatically

Development works on Apple Silicon Macs, and on x86_64 and ARM Linux.

### Enable flakes

Some Nix installers enable flakes for you. If `nix develop` says that an experimental feature is disabled, add this line to `~/.config/nix/nix.conf`:

```
experimental-features = nix-command flakes
```

### Enter the development shell

With direnv, [set up its shell hook](https://direnv.net/docs/hook.html), then run this once in the repository:

```bash
direnv allow
```

The tools then load whenever you enter the directory.

Without direnv, start the shell yourself:

```bash
nix develop
```

To run a single command without staying in the shell, use `nix develop -c`:

```bash
nix develop -c node --version
```

The first time takes a while, because Nix downloads the tools.
