#!/usr/bin/env bash
# Publishes the images that a release built and tried: publish-image.sh <image> <version> <other tag>...
# Running it again continues where it stopped.
set -euo pipefail
image=$1 version=$2
shift 2

fail() { echo "FAILED: $1" >&2; exit 1; }

# Without a tag, so nobody gets one of these before both are there.
digests=()
for platform in amd64 arm64; do
  archive=oci-archive:image-$platform/image.tar
  digest=$(skopeo inspect --format '{{.Digest}}' "$archive")
  skopeo copy --preserve-digests "$archive" "docker://$image@$digest"
  digests+=("$digest")
done

# Only a clear "not found" means that the version isn't published yet. After any other error, such as a
# registry that's down for a moment, publishing could replace it.
errors=$(mktemp)
trap 'rm -f "$errors"' EXIT
if published=$(docker buildx imagetools inspect --format '{{range .Manifest.Manifests}}{{println .Digest}}{{end}}' "$image:$version" 2>"$errors"); then
  [ "$(sort <<<"$published")" = "$(printf '%s\n' "${digests[@]}" | sort)" ] ||
    fail "$image:$version is already published, with another image. Release a new version instead."
elif [ "$(cat "$errors")" = "ERROR: $image:$version: not found" ]; then
  docker buildx imagetools create --tag "$image:$version" "${digests[@]/#/$image@}"
else
  cat "$errors" >&2
  fail "can't tell whether $image:$version is already published"
fi

# As someone without an account sees it, because GitHub makes new packages private.
skopeo inspect --raw --no-creds "docker://$image:$version" >/dev/null ||
  fail "nobody else can download $image. If the package is private, make it public on GitHub. Then run the failed jobs again."

for tag in "$@"; do docker buildx imagetools create --tag "$image:$tag" "$image:$version"; done
