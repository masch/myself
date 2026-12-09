#!/usr/bin/env bash
# Frees the two ports Playwright's own webServers bind before a run.
#
# `playwright.config.ts` sets `reuseExistingServer: false` for both servers, so a
# process left behind by a previous run cannot be reused: Playwright cannot bind,
# every spec that needs the app or the API fails on the sign-in screen after a
# timeout, and the run looks like a product regression instead of a stuck port.
# Freeing them first turns that into an ordinary run.
#
# Only the E2E ports are touched. The long-lived dev server developers keep on
# 8081 is never this script's business.
set -euo pipefail

PORTS=(8788 8082)

listener_pid() {
	local port="$1"
	if command -v ss >/dev/null 2>&1; then
		ss -ltnp 2>/dev/null |
			awk -v p=":${port}" '$4 ~ p"$" {print}' |
			grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2
	elif command -v lsof >/dev/null 2>&1; then
		lsof -nP -iTCP:"${port}" -sTCP:LISTEN -t 2>/dev/null | head -1
	fi
}

is_our_server() {
	case "$1" in
	*src/index.ts* | *"expo start"* | *"bun run dev"* | *"bun run web"* | *playwright*)
		return 0
		;;
	esac
	return 1
}

wait_until_free() {
	local port="$1" attempt
	for attempt in $(seq 1 20); do
		[ -z "$(listener_pid "$port" || true)" ] && return 0
		sleep 0.25
	done
	return 1
}

blocked=0
for port in "${PORTS[@]}"; do
	pid="$(listener_pid "$port" || true)"
	[ -z "${pid:-}" ] && continue

	cmd="$(ps -o cmd= -p "$pid" 2>/dev/null || true)"

	if ! is_our_server "$cmd"; then
		printf 'free-e2e-ports: port %s is held by something this run does not own (pid %s: %s)\n' \
			"$port" "$pid" "$cmd" >&2
		blocked=1
		continue
	fi

	printf 'free-e2e-ports: releasing port %s (pid %s)\n' "$port" "$pid"
	kill "$pid" 2>/dev/null || true
	if ! wait_until_free "$port"; then
		printf 'free-e2e-ports: port %s is still busy after signalling pid %s\n' "$port" "$pid" >&2
		blocked=1
	fi
done

if [ "$blocked" -ne 0 ]; then
	printf 'free-e2e-ports: stopping here — a run now would fail on the sign-in screen, not on what it tests\n' >&2
	exit 1
fi
