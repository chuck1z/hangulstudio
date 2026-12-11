# Stage 1: download the dictionary XML and turn it into one SQLite file.
FROM python:3.13-slim AS dictionary
ARG DICT_REF=42c0d01889f34536e9cf94fe57f62bd2055b1bde
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates
WORKDIR /src
RUN git init -q \
 && git remote add origin https://github.com/spellcheck-ko/korean-dict-nikl.git \
 && git sparse-checkout set krdict \
 && git fetch -q --depth 1 --filter=blob:none origin "$DICT_REF" \
 && git checkout -q FETCH_HEAD
COPY scripts/build_dictionary.py scripts/romanize.py /build/
RUN python /build/build_dictionary.py /src/krdict /dictionary.sqlite

# Stage 2: the web app. The XML and git stay behind in stage 1.
FROM python:3.13-slim
# WITH_ARGOS=1 adds offline translation (Argos Translate and its Korean models,
# about 1.5 GB more). Without it, the Argos option says it is not set up.
ARG WITH_ARGOS=0
# The app user has no home folder, so Argos keeps its cache in /tmp.
ENV PYTHONUNBUFFERED=1 ARGOS_PACKAGES_DIR=/app/argos XDG_CACHE_HOME=/tmp/cache
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN if [ "$WITH_ARGOS" = "1" ]; then \
      pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu argostranslate \
      && python -c "import argostranslate.package as p; p.update_package_index(); [p.install_from_path(k.download()) for k in p.get_available_packages() if {k.from_code, k.to_code} == {'ko', 'en'}]"; \
    fi
COPY --from=dictionary /dictionary.sqlite /app/data/dictionary.sqlite
COPY server/ server/
COPY web/ web/
RUN useradd --uid 10001 --no-create-home app && mkdir -p /data/tts /data/translations && chown app /data/tts /data/translations
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"
CMD ["uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "8000"]
