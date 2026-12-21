.PHONY: help web web-rebuild web-publish web-publish-test web-stop web-logs
.DEFAULT_GOAL := help
WEB_IMAGE := ghcr.io/longnguyen159/easy-sankey

help:
	@printf '%s\n' \
		'make web          Start the web app' \
		'make web-rebuild  Rebuild and start the web app' \
		'make web-publish       Build and push the ARM64 latest image to GHCR' \
		'make web-publish-test  Build and push the ARM64 web-test image to GHCR' \
		'make web-stop     Stop the web app' \
		'make web-logs     Follow the web app logs' \
		'make pi-update     Pull image on Pi server and deploy' \ 

web:
	docker compose up -d web

web-rebuild:
	docker compose up -d --build web

web-publish: WEB_TAG := latest
web-publish-test: WEB_TAG := web-test
web-publish web-publish-test:
	docker build --platform linux/arm64 --tag "$(WEB_IMAGE):$(WEB_TAG)" .
	docker push "$(WEB_IMAGE):$(WEB_TAG)"

web-stop:
	docker compose stop web

web-logs:
	docker compose logs -f web

pi-update:
	ssh admin@192.168.188.187 'cd /home/admin/easy-sankey && docker compose up -d web'