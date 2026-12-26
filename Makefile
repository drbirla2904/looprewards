# Python to use. Override when the repo is on a drive without symlinks (FAT/exFAT), e.g.
#   make test-local PY=~/.venvs/firaao/bin/python
PY ?= ./venv/bin/python
.PHONY: verify-backup restore-test deploy rollback backup logs ps shell superuser migrations-local migrations-check check-local test-local verify-local collectstatic-local run-local
deploy:
	bash ./deploy/deploy.sh
rollback:
	bash ./deploy/rollback.sh
backup:
	bash ./deploy/backup.sh
verify-backup:
	bash ./deploy/verify-backup.sh --quick
restore-test:
	bash ./deploy/verify-backup.sh --restore
logs:
	sudo journalctl -u offlet -f --no-pager
ps:
	systemctl status offlet --no-pager
shell:
	set -a; . ./.env; set +a; $(PY) manage.py shell
superuser:
	set -a; . ./.env; set +a; $(PY) manage.py createsuperuser
migrations-local:
	DEBUG=1 $(PY) manage.py makemigrations core
migrations-check:
	DEBUG=1 $(PY) manage.py makemigrations --check
check-local:
	DEBUG=1 $(PY) manage.py check
test-local:
	DEBUG=1 $(PY) manage.py test
verify-local: check-local migrations-check test-local
collectstatic-local:
	DEBUG=1 $(PY) manage.py collectstatic --noinput
run-local:
	DEBUG=1 $(PY) manage.py runserver
