{
  description = "Development environment for Sisyphus, a self-hostable issue tracker";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "aarch64-darwin"
        "x86_64-linux"
        "aarch64-linux"
      ];
      forEachSystem = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forEachSystem (pkgs: {
        default = pkgs.mkShell {
          # The browser for `pnpm test:browser`, which reads these. The folder is read-only, so
          # Playwright can't download others into it.
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.selectBrowsers {
            withChromium = false; # The full Chromium. The tests use the smaller one without windows.
            withFirefox = false;
            withWebkit = false;
            withFfmpeg = false;
          };
          PLAYWRIGHT_BROWSERS_VERSION = pkgs.playwright-driver.version;
          # On Linux, the browser crashes on machines without fonts. macOS always has them.
          PLAYWRIGHT_FONTS = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux (
            pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; }
          );

          packages = [
            pkgs.nodejs_24
            pkgs.pnpm
            pkgs.actionlint
            pkgs.shellcheck # actionlint uses it too, for the commands in workflows.

            pkgs.cargo
            pkgs.clippy
            pkgs.rust-analyzer
            pkgs.rustc
            pkgs.rustfmt
          ];
        };
      });
    };
}
