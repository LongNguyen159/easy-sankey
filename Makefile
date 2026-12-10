.PHONY: help web web-rebuild web-publish web-stop web-logs
.DEFAULT_GOAL := help
WEB_IMAGE := ghcr.io/longnguyen159/easy-sankey:web-test

help:
	@printf '%s\n' \
		'make web          Start the web app' \
		'make web-rebuild  Rebuild and start the web app' \
		'make web-publish  Build and push the ARM64 web-test image to GHCR' \
		'make web-stop     Stop the web app' \
		'make web-logs     Follow the web app logs'

web:
	docker compose up -d web

web-rebuild:
	docker compose up -d --build web

web-publish:
	docker build --platform linux/arm64 --tag "$(WEB_IMAGE)" .
	docker push "$(WEB_IMAGE)"

web-stop:
	docker compose stop web

web-logs:
	docker compose logs -f web
