# NIBE Monitor

Prosty dashboard do monitorowania pompy ciepła NIBE: statusów, parametrów pracy, zużycia energii i wykresów historycznych.

## Uruchomienie lokalne

W katalogu projektu uruchom:

```bash
python -m http.server 8000
```

Otwórz [http://localhost:8000](http://localhost:8000).

## Testy lokalne

Uruchom testy standardowej biblioteki Pythona:

```bash
python -m unittest discover -s tests
```

Testy JavaScript (moduły w `web/`) korzystają z wbudowanego test runnera Node.js — nie wymagają instalacji zależności:

```bash
node --test tests/js/*.test.mjs
```

## Struktura projektu

```
index.html              Szkielet strony, ładowanie modułów i styli
web/                    Frontend (moduły ES, bez bundlera)
  app.js                Klasa App: stan, render, odświeżanie, eventy
  config.js             Konfiguracja (TIME_FRAMES, KPIS, CHART_CONFIG), pomocniki KPI
  dataLoader.js         Pobieranie danych (data_stream, hourly_stats, power_model)
  dataProcessing.js     Przetwarzanie próbek: stany pracy, cykle, statystyki, sliceByTsRange
  charts.js             ChartManager: tworzenie/aktualizacja instancji Chart.js
  chartController.js    Widoczność wykresów, lazy rendering, fullscreen, resize
  chartData.js / chartScales.js / chartPlugins.js   Konfiguracje wykresów
  kpiModel.js           Budowa kafelków KPI (indeks wykresów, trendy)
  templateManager.js    Składanie HTML (render KPI, wykresów, nawigacji)
  components/           KpiComponent, ChartComponent, NavigationComponent
  parameterEditor.js    Dialog zmiany parametrów NIBE przez bramę Cloudflare
  auth.js               Ekran hasła (SHA-256, localStorage)
  filterScroll.js       Przewijanie paska filtrów (kółko, przeciąganie)
  utils.js              Formatowanie dat, trendy, agregacje dzienne/miesięczne
scripts/                Narzędzia Pythona (uruchamiane w GitHub Actions)
  fetch_nibe.py         Pobranie próbek z myUplink, dopisanie do strumienia
  data_utils.py         Magazyn JSONL, checkpointy, model mocy, statystyki godzinowe
  set_nibe_parameters.py  Zapis parametrów do pompy (walidacja zakresów i kroku)
  repair_and_rebuild.py Wyrównanie timestampów i przebudowa plików pochodnych
  scan_nibe.py / generate_*.py / find_longest_cycles.py   Narzędzia diagnostyczne
cloudflare/             Worker bramki ustawień (worker.js + wrangler.toml)
data/                   Dane (JSONL + JSON), model mocy (power_model.json, wspólny dla frontendu i skryptów), checkpointy ingestu
tests/                  Testy: test_data_utils.py, test_nibe_parameters.py (unittest) oraz tests/js/*.test.mjs (node --test)
.github/workflows/      Aktualizacja danych, zapis parametrów, deploy Workera
```

## Zmiana parametrów NIBE

Kafelki „Stopniominuty” i „Krzywa / Przesunięcie” mają przycisk edycji. Zapis uruchamia workflow `.github/workflows/nibe_set_parameters.yml`, który używa sekretów `NIBE_CLIENT_ID` i `NIBE_CLIENT_SECRET`. Przed `PATCH` pobiera metadane z myUplink i sprawdza, czy parametry `40941`, `47007` i `47011` są zapisywalne oraz czy wartości pasują do zakresu i kroku.

Żądania przyjmuje Cloudflare Worker z `cloudflare/worker.js`. Aby go wdrożyć:

1. Uzupełnij `GITHUB_REPOSITORY`, `GITHUB_REF` i `ALLOWED_ORIGIN` w `cloudflare/wrangler.toml`. Repozytorium i origin `https://mrobaczyk.github.io` są już ustawione.
2. W ustawieniach repozytorium GitHub dodaj sekrety `CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID`. Token Cloudflare utwórz z szablonu **Edit Cloudflare Workers** i ogranicz do właściwego konta.
3. Uruchom ręcznie workflow **Deploy NIBE Settings Worker** w zakładce **Actions**. To pierwszy deploy; URL będzie miał postać `https://nibe-settings-gateway.<twoje-konto>.workers.dev`.
4. W **Workers & Pages** otwórz `nibe-settings-gateway` → **Access** → **Protect this Worker behind Access**. Wybierz **All traffic** i dodaj politykę **Allow** ograniczoną do swojego adresu e-mail.
5. Utwórz fine-grained token GitHub ograniczony do repozytorium `nibe` z uprawnieniem **Actions: Read and write**. Dodaj go w Cloudflare Dashboard: **Workers & Pages → nibe-settings-gateway → Settings → Variables and Secrets → Add secret**, nazwa `GITHUB_TOKEN`.
6. W aplikacji Access Workera otwórz **Advanced settings → Cross-Origin Resource Sharing (CORS)** i włącz **Bypass OPTIONS requests to origin**. Worker obsługuje preflight i dopuszcza wyłącznie `https://mrobaczyk.github.io`.
7. Ustaw `SETTINGS_API_URL` w `web/config.js` na `https://nibe-settings-gateway.michalrobaczyk.workers.dev` i opublikuj stronę. Worker używa natywnego `ctx.access`, więc nie potrzebuje `ACCESS_TEAM_DOMAIN` ani `ACCESS_AUD`.

Bezpośrednie wejście na adres Workera nie zawiera nagłówka `Origin`, więc Worker nie stosuje wtedy ograniczenia CORS. Aplikacja Access musi jednak nadal chronić Workera — jeżeli wejście na adres Workera nie pokazuje ekranu logowania Access, sprawdź, czy aplikacja Access ma włączone **Protect this Worker behind Access** dla właściwego hosta. Przeglądarka i `workers.dev` są różnymi domenami. Jeżeli aplikacja pokazuje komunikat o braku połączenia z bramą, oznacza to zwykle zablokowane cookie Cloudflare Access w żądaniu cross-site. W takim przypadku użyj własnej domeny dla Workera i umieść dashboard oraz endpoint pod tą samą domeną nadrzędną; sama zmiana kodu JavaScript nie może obejść blokady cookie.

Sekrety NIBE pozostają w GitHub Actions; `GITHUB_TOKEN` jest sekretem Workera, a `CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID` służą tylko workflow deployującemu. Nie umieszczaj żadnego z nich w kodzie przeglądarki. Zapis wymaga również uprawnień zapisu dla aplikacji myUplink używanej przez `NIBE_CLIENT_ID`; odpowiedź 403 oznacza, że dostęp API trzeba nadać po stronie myUplink.

## Style (Tailwind)

CSS Tailwinda jest zbudowany statycznie do `web/tailwind.css` (brak runtime CDN). Po zmianie klas w HTML/JS przebuduj:

```bash
npx --registry=https://registry.npmjs.org tailwindcss@3.4.17 -c tailwind.config.js -i web/tailwind.input.css -o web/tailwind.css --minify
```

Klasy składane dynamicznie (np. `hover:bg-${color}-600` w `web/components/ChartComponent.js`, kolory statusów w `web/config.js`) są niewidzialne dla skanera — dodaj je do `safelist` w `tailwind.config.js`. Testy `tests/js/stylesheets.test.mjs` pilnują braku CDN i obecności krytycznych klas.

## Dane

Frontend korzysta z `data/data_stream.json` i `data/hourly_stats.json`. Aktualizację danych pobranych z myUplink obsługuje `scripts/fetch_nibe.py`, uruchamiany przez workflow `.github/workflows/nibe_update.yml`. Workflow wymaga sekretów `NIBE_CLIENT_ID` i `NIBE_CLIENT_SECRET`.

Klasyfikacja defrostów i restartów technologicznych jest częściowo szacowana na podstawie flagi `defrosting`, temperatur oraz czasu pracy sprężarki między próbkami; brak flagi nie wyklucza defrostu. Po trzech godzinach szacowanej pracy od poprzedniego restartu nieoflagowane zdarzenie jest traktowane jako restart technologiczny.

Wykres „Starty sprężarki” dzieli sumy godzinowe na normalne starty CO/CWU, defrosty, restarty technologiczne i nieustalone. Podział wykorzystuje dostępne próbki i powyższą klasyfikację, więc jest szacunkowy; starty bez wystarczających danych lub z niespójnego przedziału są nieustalone. Suma kategorii pozostaje zgodna ze statystykami godzinowymi.

Workflow dopisuje rekordy do plików JSONL i przechowuje stan strumienia w `data/ingest_state.json`, a checkpoint statystyk godzinowych w `data/hourly_state.json`. Skrypt `python scripts/repair_and_rebuild.py` wyrównuje timestampy do siatki 5-minutowej, uzupełnia krótkie luki poprzednim pomiarem (limit jest ustawiony w skrypcie) i przebudowuje `data_stream.json` oraz statystyki godzinowe. Większe przerwy rozpoczynają nowy segment siatki czasu.

Historia rzadko zmienianej konfiguracji pompy (dwa harmonogramy CWU, progi start/stop CWU, `start_gm_level`, `filter_time`) jest zapisywana w `data/config_history.json` przez ręczny workflow `.github/workflows/nibe_scan.yml` (`scripts/scan_nibe.py`, lista parametrów w `scripts/config_history.py`). Pierwszy wpis to pełny punkt bazowy (jego timestamp został cofnięty do początku danych, zakładając niezmienioną konfigurację), kolejne zawierają tylko zmienione parametry; czasy są w UTC. `start_gm_level` i `filter_time` nie są już zapisywane co 5 minut - frontend dokleja je do próbek z historii konfiguracji. Comfort mode w harmonogramach: 0 = Oszczędny, 1 = Normalny, 2 = Luksusowy, -1 = wyłączony.

Wykresy można włączać i wyłączać kafelkami KPI; wybór jest zapisywany w przeglądarce. Wykresy tworzą się dopiero w pobliżu widoku, a dla zakresów miesięcznych i `90d` wykresy liniowe są ukrywane.
