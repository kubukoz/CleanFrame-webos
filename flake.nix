{
  description = "CleanFrame launcher for a rooted LG C2 (Homebrew Channel)";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "aarch64-darwin" "x86_64-darwin" "aarch64-linux" "x86_64-linux" ];
      forAll = f: nixpkgs.lib.genAttrs systems (s: f nixpkgs.legacyPackages.${s});
      version = (builtins.fromJSON (builtins.readFile ./app/appinfo.json)).version;
    in
    {
      packages = forAll (pkgs: rec {
        app = pkgs.runCommand "cleanframe-app" { } ''
          cp -r ${./app} $out && chmod -R u+w $out
          echo 'window.CF_BUILD="${version}";' > $out/build.js
        '';

        # App plus the start/Home-button service, idle until `tv autostart-on`.
        default = pkgs.runCommand "cleanframe-ipk" { nativeBuildInputs = [ pkgs.ares-cli ]; } ''
          export HOME=$TMPDIR NODE_NO_WARNINGS=1
          cp -r ${app} app && cp -r ${./service} service && chmod -R u+w app service
          mkdir $out
          ares-package app service -o $out
          mv $out/*.ipk $out/cleanframe.ipk
        '';

        hub = pkgs.runCommand "cleanframe-hub" { } ''
          cp -r ${./web} $out && chmod -R u+w $out
          rm -r $out/test
          chmod +x $out/cleanframectl
        '';

        tv = pkgs.writeShellApplication {
          name = "tv";
          runtimeInputs = [ pkgs.openssl ];
          text = ''
            export IPK=${default}/cleanframe.ipk HUB=${hub}
          '' + builtins.readFile ./tv.sh;
        };
      });

      devShells = forAll (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs self.packages.${pkgs.stdenv.hostPlatform.system}.tv ];
        };
      });
    };
}
