#!/usr/bin/env bash
# Uploads the static export to Cloudflare Pages, but only once Cloudflare Access
# is already in front of it. The trainer is private: if the login gate is not
# answering on both the production and the preview hostnames, nothing uploads.
#
#   CF_PAGES_PROJECT=<project> pnpm deploy:pages
#
# See DEPLOY-IPHONE.md for the one-time Cloudflare setup this checks for.
set -euo pipefail

project="${CF_PAGES_PROJECT:?Set CF_PAGES_PROJECT to the Pages project name}"
host="${project}.pages.dev"
cd "$(dirname "$0")/.."

gated() {
  # Access answers an unauthenticated request with a redirect to the team's
  # login at <team>.cloudflareaccess.com. Anything else means the site is open.
  local url="$1" code location
  read -r code location < <(curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$url")
  if [[ "$code" =~ ^30[0-9]$ && "$location" == *".cloudflareaccess.com/"* ]]; then
    echo "gated: $url"
  else
    echo "NOT GATED: $url answered $code ${location:-}" >&2
    return 1
  fi
}

gated "https://${host}/odds/"
# Preview deployments get their own hostnames; the wildcard must be covered too.
gated "https://gate-check.${host}/"

pnpm build
pnpm check:offline

read -r -p "Upload out/ to ${host}? [y/N] " ok
[[ "$ok" == "y" || "$ok" == "Y" ]] || { echo "Not uploaded."; exit 1; }
pnpm dlx wrangler@4 pages deploy out --project-name "$project" --branch main --commit-dirty=true
gated "https://${host}/odds/"
