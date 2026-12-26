#!/bin/bash
set -euo pipefail

# Publish only the verified bytes built from this checkout.
repo=${GITHUB_REPOSITORY:?}
commit=${GITHUB_SHA:?}
[[ "$(git rev-parse HEAD)" == "$commit" ]]
version=$(node -p 'require("./package.json").version')
dmg="LocalFlow-${version}-universal.dmg"
(cd release && shasum -a 256 -c "$dmg.sha256")
sha=$(shasum -a 256 "release/$dmg" | cut -d ' ' -f 1)
node -e '
  const [report, version, hash] = process.argv.slice(1);
  const data = JSON.parse(require("node:fs").readFileSync(report, "utf8"));
  if (data.version !== version || data.sha256 !== hash || !data.smoke.packaged ||
      data.smoke.errors.length || data.smoke.requests.length) process.exit(1);
' "release/$dmg.report.json" "$version" "$sha"

# Keep prior published assets intact when several commits share a version.
tag="v$version"
tags=$(git ls-remote --tags origin "refs/tags/$tag")
if [[ -n "$tags" && "${tags%%[[:space:]]*}" != "$commit" ]]; then
  tag="v$version-${commit:0:12}"
fi
# A failed asset upload can leave an unpublished draft. Only resume our own build.
resume=false
if state=$(gh release view "$tag" -R "$repo" --json isDraft,targetCommitish --jq '[.isDraft,.targetCommitish] | @tsv' 2>/dev/null); then
  if [[ "$state" == false$'\t'* ]]; then
    [[ "$(git ls-remote origin "refs/tags/$tag" | cut -f1)" == "$commit" ]]
    assets=$(gh release view "$tag" -R "$repo" --json assets --jq '.assets[].name')
    grep -Fx "$dmg" <<< "$assets"
    grep -Fx "$dmg.sha256" <<< "$assets"
    exit 0
  fi
  [[ "$state" == true$'\t'"$commit" ]]
  resume=true
fi
latest=false
if [[ "$(gh api "repos/$repo/commits/main" --jq .sha)" == "$commit" ]]; then
  latest=true
fi
notes=$(mktemp)
trap 'rm -f "$notes"' EXIT
cat > "$notes" <<EOF
适用于 macOS 13 及以上版本，支持 Apple 芯片和 Intel Mac。

下载 **$dmg**，退出旧版，打开安装盘，将 LocalFlow 拖到 Applications 后启动。桌面应用无需安装 Node.js。个人数据保存在本机。

此版本使用本地 ad-hoc 签名，未经过 Apple 公证。macOS 可能会阻止首次打开。请核对来源和校验值，详见[安装说明](https://github.com/$repo/blob/$commit/docs/14-dmg-distribution.md)。

构建提交 [$commit](https://github.com/$repo/commit/$commit)

SHA-256 \`$sha\`
EOF
if [[ "$resume" == true ]]; then
  gh release upload "$tag" "release/$dmg" "release/$dmg.sha256" -R "$repo" --clobber
  gh release edit "$tag" -R "$repo" --notes-file "$notes" --draft=false --latest="$latest"
  exit 0
fi
gh release create "$tag" "release/$dmg" "release/$dmg.sha256" \
  -R "$repo" --target "$commit" --title "LocalFlow ${tag#v} · macOS Universal" \
  --notes-file "$notes" --latest="$latest"
