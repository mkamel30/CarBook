// Polish automotive translations for CarBook
const plRaw = `
# Metadata
lang_code = pl
lang_name = Polski
dir = ltr

# App Branding
app_name = CarBook
app_tagline = Inteligentny dziennik serwisowy i rejestr spalania pojazdu
app_welcome_title = Witamy w CarBook
app_welcome_desc = Dodaj swój pojazd, aby monitorować zużycie paliwa, interwały serwisowe oraz otrzymywać inteligentne alerty przebiegu.
app_add_first_car = Dodaj swój pojazd
app_no_vehicles = Brak dodanych pojazdów
app_select_prompt = Dodaj lub wybierz pojazd, aby rozpocząć

# Navigation
nav_current_vehicle = Bieżący pojazd
nav_add_vehicle = Dodaj
nav_overview = Panel główny
nav_fuel = Tankowania i spalanie
nav_maintenance = Serwis i naprawy
nav_alerts = Terminy i alerty
nav_manual = Instrukcja OEM
nav_doctor = Doradca techniczny AI
nav_report = Raport pojazdu
nav_settings = Ustawienia i AI

# Top Header Actions
btn_add_fuel = Zarejestruj tankowanie
btn_add_maintenance = Zarejestruj serwis / olej
header_odometer = Przebieg:
header_plate = Tablica:
header_no_plate = Brak tablicy
unit_km = km
unit_egp = EGP
unit_currency = zł
unit_liter = l
unit_l_per_100km = l/100km

# Overview Tab
ov_current_odometer = Bieżący przebieg
ov_avg_consumption = Średnie zużycie paliwa
ov_calculating = Obliczanie...
ov_total_fuel_cost = Łączny koszt paliwa
ov_total_maint_cost = Łączny koszt serwisu
ov_upcoming_alerts = Nadchodzące czynności serwisowe
ov_view_all = Zobacz wszystkie
ov_recent_fuel = Ostatnie tankowania
ov_recent_maint = Ostatnie wpisy serwisowe
ov_full_tank = Do pełna
ov_partial_tank = Częściowe
ov_no_logs_yet = Brak zarejestrowanych wpisów

# Fuel Tab
fuel_title = Rejestr tankowań i zużycia paliwa
fuel_desc = Precyzyjne obliczanie l/100km oraz kosztu za kilometr między kolejnymi tankowaniami do pełna
fuel_btn_new = Nowe tankowanie
fuel_btn_export_excel = Eksportuj do Excela (.xlsx)
fuel_th_date = Data
fuel_th_odometer = Przebieg
fuel_hint_prev_reading = Ostatni odczyt: {odo}
fuel_th_liters = Ilość
fuel_th_price_per_l = Cena / l
fuel_th_total_cost = Suma
fuel_th_type = Rodzaj
fuel_th_consumption = Spalanie (l/100km)
fuel_th_cost_per_km = Koszt / km
fuel_th_notes = Notatki
fuel_th_actions = Akcje
fuel_full_badge = Do pełna
fuel_partial_badge = Częściowe
fuel_na = B/D
fuel_empty_state = Brak wpisów tankowań dla tego pojazdu.

# Maintenance Tab
maint_title = Historia serwisu, części i wymian oleju
maint_desc = Kompletny rejestr faktur i usług ze szczegółowym podziałem na części (nowe / OEM) oraz robociznę
maint_btn_new = Nowy wpis serwisowy
maint_btn_export_excel = Eksportuj do Excela (.xlsx)
maint_th_date = Data
maint_th_odometer = Przebieg
maint_th_service = Zakres czynności
maint_th_parts_detail = Wyszczególnienie części
maint_th_workshop = Warsztat / Serwis
maint_th_costs = Koszty (części + robocizna)
maint_th_total = Razem
maint_th_actions = Akcje
maint_parts_count = części
maint_labor = Robocizna
maint_cond_new = Nowa / OEM
maint_cond_used = Używana / Regenerowana
maint_empty_state = Brak wpisów serwisowych dla tego pojazdu.

# Schedules & Alerts Tab
alerts_title = Harmonogram przeglądów okresowych i alerty
alerts_desc = Inteligentne alerty oparte na przebiegu i czasie, chroniące Twój pojazd przed przekroczeniem terminu serwisu
alerts_filter_all = Wszystkie
alerts_filter_urgent = Pilne / Przekroczone
alerts_filter_due_soon = Zbliżające się
alerts_status_ok = Stan prawidłowy
alerts_status_due_soon = Wymagany wkrótce
alerts_status_overdue = Przekroczony termin serwisu!
alerts_interval = Interwał:
alerts_last_done = Ostatnio wykonano przy:
alerts_remaining = Pozostało:
alerts_passed = Przekroczono o:
alerts_btn_edit_baseline = Ustaw bazę serwisu
alerts_btn_mark_done = Wykonano teraz
alerts_modal_edit_title = Ustawienie ostatniego serwisu
alerts_modal_odo_label = Przebieg przy ostatniej wymianie (km)
alerts_modal_date_label = Data ostatniej wymiany
alerts_modal_interval_label = Interwał serwisowy (km)
alerts_modal_save = Zapisz
alerts_modal_cancel = Anuluj
alerts_baseline_tip = Brak wcześniejszego wpisu dla tej czynności

# OEM Manual Tab
manual_title = Specyfikacja fabryczna OEM
manual_desc = Certyfikowane dane techniczne dotyczące płynów, olejów, ciśnienia w oponach i paliwa dla
manual_btn_fetch = Pobierz dane OEM przez AI
manual_btn_refresh = Odśwież dane przez AI
manual_loading = Przeszukiwanie fabrycznych instrukcji serwisowych...
manual_loading_sub = AI weryfikuje zalecaną lepkość oleju silnikowego, pojemności układów, płyn przekładniowy, chłodzący i ciśnienia opon.
manual_card_engine_oil = Olej silnikowy i pojemność
manual_field_oil_viscosity = Zalecana lepkość i norma:
manual_field_oil_capacity = Pojemność układu (z filtrem):
manual_card_fluids = Płyny napędowe i chłodzące
manual_field_trans_fluid = Olej przekładniowy (ATF / CVT / Manual):
manual_field_coolant = Płyn chłodzący silnika:
manual_field_brake_fluid = Płyn hamulcowy (norma DOT):
manual_card_tire_pressure = Ciśnienie w oponach (na zimno)
manual_field_tire_front = Opony przednie:
manual_field_tire_rear = Opony tylne:
manual_card_fuel_ignition = Układ paliwowy i zapłonowy
manual_field_tank_capacity = Pojemność zbiornika paliwa:
manual_field_octane = Zalecana liczba oktanowa:
manual_field_spark_plugs = Świece zapłonowe:
manual_card_battery = Akumulator i instalacja elektryczna
manual_field_battery = Parametry akumulatora:
manual_card_oem_tips = Zalecenia eksploatacyjne producenta
manual_empty_title = Brak pobranych danych technicznych OEM
manual_empty_desc = Użyj AI, aby pobrać fabryczne specyfikacje olejów, płynów, ciśnienia w oponach i pojemności baku dla Twojego pojazdu.
manual_empty_btn = Pobierz dane OEM teraz
manual_not_specified = Nie określono

# AI Car Doctor Tab
doc_title = Konsultacja z doradcą technicznym AI
doc_desc = Skonsultuj się z wirtualnym mistrzem serwisu w sprawie objawów, nietypowych dźwięków, kodów błędów OBD-II lub interwałów wymian
doc_input_label = Opisz objaw, dźwięk lub kod błędu:
doc_input_placeholder = Przykład: Słyszę stukanie przy skręcie w prawo przy niskiej prędkości, co oznacza błąd P0420? Kiedy wymienić rozrząd w moim aucie?
doc_quick_title = Szybkie zapytania:
doc_quick_1 = Delikatne stukanie przy ostrych skrętach
doc_quick_2 = Drgania kierownicy podczas hamowania
doc_quick_3 = Słabe przyspieszenie i spadek mocy
doc_quick_4 = Najlepsza lepkość oleju na wysokie temperatury latem
doc_btn_submit = Zapytaj doradcę AI
doc_btn_loading = Analiza objawów i historii pojazdu...
doc_welcome_title = Jak działa doradca techniczny AI?
doc_welcome_desc = Asystent łączy Twój aktualny przebieg, historię dotychczasowych napraw oraz fabryczne biuletyny serwisowe dla Twojego modelu auta, aby dostarczyć trafną diagnozę.
doc_your_query = Twoje zapytanie:
doc_advice_title = Diagnoza i zalecenia mistrza serwisu:
doc_btn_streaming = Pisze teraz... ({seconds}s)
doc_btn_stop = Anuluj
doc_retrying = Pierwszy model milczy — próbuję szybszego...
doc_source_local = Odpowiedź z lokalnego silnika reguł (AI nie odpowiedziało)
doc_partial_notice = Odpowiedź dotarła ucięta przez wolnego dostawcę

# Report Tab
rep_title = Raport stanu technicznego i historii pojazdu (Dla kupującego / Właściciela)
rep_desc = Zweryfikowana i przejrzysta dokumentacja przebiegu, historii serwisowej oraz wymienionych części
rep_btn_print = Drukuj oficjalny raport / PDF
rep_btn_excel = Eksportuj pełną dokumentację do Excela (.xlsx)
rep_btn_excel_maint = Eksportuj serwis do Excela
rep_btn_excel_fuel = Eksportuj tankowania do Excela
rep_official_seal = Certyfikowany raport przeglądów i serwisu wygenerowany przez system CarBook
rep_sig_owner = Podpis właściciela pojazdu:
rep_sig_inspector = Podpis diagnosty / Pieczęć serwisu:
rep_heading = Certyfikowany raport okresowy przeglądu i obsługi pojazdu
rep_date = Data sporządzenia raportu:
rep_summary_odometer = Potwierdzony przebieg
rep_summary_oil = Zalecany olej silnikowy
rep_summary_total_maint = Łączna liczba zarejestrowanych usług
rep_table_title = Udokumentowana historia obsługi i płynów eksploatacyjnych:
rep_th_date = Data
rep_th_odometer = Przebieg
rep_th_service = Wykonana usługa
rep_th_workshop = Warsztat / Stacja
rep_th_cost = Koszt
rep_th_notes = Uwagi

# Notifications
notif_title = Powiadomienia serwisowe i alerty na urządzeniu
notif_desc = Włącz powiadomienia na telefonie lub w przeglądarce, aby otrzymywać przypomnienia o zbliżających się przeglądach
notif_status_enabled = Powiadomienia na tym urządzeniu są aktywne ✅
notif_status_disabled = Powiadomienia są wyłączone 🔕
notif_status_unsupported = Powiadomienia nie są obsługiwane przez tę przeglądarkę/urządzenie
notif_btn_enable = Włącz powiadomienia urządzenia
notif_btn_test = Wyślij powiadomienie testowe 🔔
notif_test_sent = Powiadomienie testowe wysłane pomyślnie!
notif_urgent_banner = Pilny alert serwisowy: Masz czynności serwisowe wymagane natychmiast lub przekroczone!
notif_view_alerts = Zobacz alerty

# Settings Tab
set_title = Ustawienia systemu i konfiguracja AI
set_fuel_pricing_title = Rodzaje i ceny paliwa
set_fuel_pricing_desc = Zdefiniuj rodzaje i ceny paliwa, aby automatycznie obliczać litry i koszty przy każdym nowym tankowaniu
set_fuel_add_btn = Dodaj nowy rodzaj paliwa
set_ai_title = Konfiguracja dostawcy AI
set_ai_desc = Wprowadź własny klucz API Google Gemini lub OpenRouter, aby pobierać zalecenia dotyczące oleju, harmonogramów i konsultacji AI. Klucz jest bezpiecznie przechowywany lokalnie.
set_ai_provider = Dostawca AI
set_ai_key_label = Klucz API
set_ai_key_saved = Skonfigurowany klucz:
set_ai_key_placeholder = Wprowadź nowy klucz API, aby zaktualizować...
set_save_btn = Zapisz ustawienia
set_save_success = Ustawienia zostały pomyślnie zapisane!

# Modals - Add Vehicle Modal
modal_car_add_title = Dodaj nowy pojazd
modal_car_name_label = Nazwa pojazdu (np. Moje auto codzienne / Samochód rodzinny)
modal_car_name_placeholder = Moje auto codzienne
modal_car_make = Marka
modal_car_model = Model
modal_car_year = Rok produkcji
modal_car_plate = Numer rejestracyjny (opcjonalnie)
modal_car_init_odo = Przebieg początkowy (km)
modal_car_ai_box = Sugeruj olej silnikowy i harmonogram z AI
modal_car_ai_btn = Wyszukaj i zaproponuj
modal_car_ai_loading = Wyszukiwanie...
modal_car_ai_found = Znaleziono fabryczne rekomendacje
modal_car_ai_oil = Sugerowany olej:
modal_car_ai_note = Harmonogram przeglądów zostanie automatycznie wygenerowany.
modal_car_oil_label = Zalecany olej silnikowy
modal_car_btn_save = Zapisz pojazd
modal_car_edit_title = Edytuj dane pojazdu
modal_car_btn_update = Zaktualizuj pojazd
modal_car_engine_cc = Pojemność silnika (CC / Litry)
modal_car_engine_cc_placeholder = np. 1600cc, 1.5 Turbo lub 2.0L
action_add_vehicle = Dodaj kolejny pojazd
btn_edit_vehicle = Edytuj pojazd
btn_delete_vehicle = Usuń pojazd
confirm_delete_vehicle = Czy na pewno chcesz usunąć ten pojazd? Wszystkie powiązane wpisy paliwa i serwisu zostaną trwale usunięte.
detect_fuel_prices_btn = Pobierz aktualne ceny paliw dla mojej lokalizacji
detect_fuel_prices_success = Zastosowano ceny paliw
fuel_prices_fetching = Pobieranie...
fuel_prices_from_server = Ceny z serwera
fuel_prices_from_bundle = Brak dostępu do serwera — ceny wbudowane w tę wersję aplikacji
fuel_prices_as_of = stan na {date}
fuel_prices_no_date = brak daty weryfikacji
fuel_prices_source = Źródło:
fuel_prices_replace_confirm = Spowoduje to zastąpienie ręcznie zmienionych cen paliw. Kontynuować?
country_select_label = Kraj / Region dla cen paliw

# Modals - Fuel Modal
modal_fuel_new_title = Zarejestruj tankowanie
modal_fuel_edit_title = Edytuj tankowanie
modal_fuel_type_label = Rodzaj paliwa (z Ustawień)
modal_fuel_liters_label = Ilość paliwa (litry)
fuel_derived_hint = Obliczone automatycznie
ov_section_metrics = Podsumowanie pojazdu
ov_banner_tip = Dodaj widget CarBook do ekranu głównego, aby zapisać tankowanie jednym dotknięciem.
ov_banner_dismiss_aria = Ukryj wskazówkę
ov_hero_month_cost = Wydatki w tym miesiącu
ov_hero_last_price = Ostatnia cena za litr
ov_trends_title = Trend zużycia
ov_trends_last = Ostatnie
ov_trends_avg = Średnie
ov_trends_change = Zmiana
tl_next_due = Następny przy {odo} km
tl_entries_count = wpisy
tl_undated = Bez daty
fuel_unnamed_fill = Tankowanie
maint_unnamed_service = Serwis
navtab_overview = Pulpit
navtab_fuel = Paliwo
navtab_maintenance = Serwis
navtab_doctor = Lekarz
navtab_more = Więcej
drawer_title = Menu
drawer_close_aria = Zamknij menu
drawer_group_navigation = Nawigacja
drawer_group_preferences = Preferencje
drawer_group_account = Konto
drawer_backup = Kopia i przywracanie
modal_fuel_price_label = Cena za litr
modal_fuel_total_label = Łączna zapłacona kwota
modal_fuel_full_tank_checkbox = Tankowanie do pełna (wymagane do obliczenia l/100km)
modal_fuel_notes_label = Notatki (opcjonalnie)
modal_fuel_btn_save = Zapisz tankowanie
modal_fuel_btn_update = Zaktualizuj tankowanie

# Modals - Maintenance Modal
modal_maint_new_title = Zarejestruj serwis / wymianę oleju
modal_maint_edit_title = Edytuj wpis serwisowy
modal_maint_date = Data
modal_maint_odo = Przebieg (km)
modal_maint_title_label = Zakres wykonanych prac
modal_maint_title_placeholder = np. Wymiana oleju syntetycznego 5W-30 + oryginalny filtr oleju
modal_maint_parts_box_title = Wyszczególnienie części i materiałów
modal_maint_add_part_btn = Dodaj część zamienną
modal_maint_part_name = Nazwa części
modal_maint_part_cond_new = Nowa / Oryginał OEM
modal_maint_part_cond_used = Używana / Regenerowana
modal_maint_part_price = Cena
modal_maint_parts_total_label = Łączny koszt części
modal_maint_labor_label = Koszt robocizny
modal_maint_total_label = Suma całkowita
modal_maint_workshop = Warsztat / Serwis (opcjonalnie)
modal_maint_next_odo = Docelowy przebieg następnego serwisu (opcjonalnie)
modal_maint_btn_save = Zapisz wpis
modal_maint_btn_update = Zaktualizuj wpis

# Common Actions & Dialogs
btn_cancel = Anuluj
btn_edit = Edytuj
btn_delete = Usuń
btn_confirm = Potwierdź
btn_retry = Ponów
confirm_delete_fuel = Czy na pewno chcesz usunąć ten wpis tankowania?
confirm_delete_maint = Czy na pewno chcesz usunąć ten wpis serwisowy?
modal_make_model_required = Najpierw podaj markę i model

# Loading / Error UI
load_error_title = Nie udało się wczytać danych
load_error_desc = Sprawdź połączenie lub serwer i spróbuj ponownie.

# Dashboard stat labels
dash_stat_odo = Przebieg

# Alert statuses & counts (interpolated / plural)
alerts_overdue_by = Po terminie o {km} km
alerts_due_soon_remaining = Wkrótce (pozostało {km} km)
alerts_good_remaining = Stan dobry (pozostało {km} km)
alerts_mark_done_success = Gotowe!
rep_records_count__one = {count} zapisany wpis
rep_records_count__two = {count} zapisane wpisy
rep_records_count__few = {count} zapisane wpisy
rep_records_count__many = {count} zapisanych wpisów
rep_records_count__other = {count} zapisane wpisy
notif_urgent_items__one = {count} czynność wymagana
notif_urgent_items__two = {count} czynności wymagane
notif_urgent_items__few = {count} czynności wymagane
notif_urgent_items__many = {count} czynności wymaganych
notif_urgent_items__other = {count} czynności wymagane

# Accessibility & auth labels
vehicle_actions_aria = Opcje pojazdu
fab_add_entry_aria = Dodaj wpis
btn_login_google = Zaloguj się przez Google
btn_login_short = Zaloguj

# Maintenance modal derived total
modal_maint_total_derived_hint = Obliczane automatycznie z części + robocizny

# Sync status chip & auth handoff (mobile shell)
sync_ready = Gotowy
sync_local_only = Tryb lokalny (bez serwera)
sync_offline = Offline
sync_syncing = Synchronizacja…
sync_synced = Zsynchronizowano (+{pushed}/↓{pulled})
sync_failed = Synchronizacja nieudana: {message}
handoff_login_failed = Logowanie nieudane ({stage}: {reason})
handoff_session_ended = Sesja wygasła — zaloguj się ponownie
handoff_signin_required = Zaloguj się, aby użyć tej funkcji

# Settings card titles & account section (settings tab)
set_account_title = Konto użytkownika i synchronizacja
set_logged_in = Zalogowano
set_not_logged_in = Niezalogowany
set_sign_out = Wyloguj
set_login_desc = Zaloguj się kontem Google, aby powiązać pojazdy ze swoim kontem i bezpiecznie synchronizować dane między urządzeniami.
set_backup_title = Kopia zapasowa i przywracanie
set_backup_desc = Pobierz pełną kopię pojazdów i historii jako jeden plik JSON. Przywróć go na dowolnym urządzeniu.
set_backup_download = Pobierz kopię
set_backup_login_first = Zaloguj się, aby używać kopii zapasowych.
set_backup_restore_from_file = Przywróć z pliku
set_backup_unrecognised_file = Nieznany plik.
set_backup_restored = Przywrócono: {count} wierszy.
set_backup_saved = Zapisano kopię zapasową: {name}
set_backup_cancelled = Anulowano zapis.
set_backup_save_failed = Nie udało się zapisać kopii na tym urządzeniu.
# Zapis plików (eksporty Excel i kopia zapasowa)
file_saved = Zapisano {name}
file_save_failed = Nie udało się zapisać pliku na tym urządzeniu.
set_backup_merge_title = Scal (bezpieczne)
set_backup_merge_desc = Dopełnia brakujące wiersze, niczego nie nadpisuje.
set_backup_replace_title = Zastąp wszystko
set_backup_replace_desc = Usuwa bieżące dane i zastępuje je zawartością pliku. Nieodwracalne.
set_backup_replace_ack = Rozumiem, że zastąpienie usunie moją bieżącą historię.
set_backup_restore_btn = Przywróć teraz
set_data_not_backed_up = Twoje dane istnieją tylko na tym urządzeniu i nie mają żadnej kopii zapasowej. Wyczyszczenie pamięci przez system usunie je bezpowrotnie. Zaloguj się, aby mieć kopię na serwerze, którą zawsze możesz przywrócić.
set_data_waiting_upload = Oczekuje na wysyłkę: {count}. Twoje dane są tu bezpieczne i trafią na serwer automatycznie po odzyskaniu połączenia.
set_data_backed_up = Kopia zapasowa zapisana na Twoim koncie. Po wylogowaniu lub reinstalacji wystarczy zalogować się ponownie.
set_lang_title = Język aplikacji
set_lang_desc = CarBook obsługuje wiele języków skonfigurowanych za pomocą plików .cfg. Zmień język w dowolnym momencie.
set_theme_title = Motyw aplikacji
set_theme_desc = Wybierz jeden z czterech motywów. Wybór jest zapisywany na tym urządzeniu i stosowany natychmiast.
set_ai_badge = AI gotowe i zarządzane przez serwer (100% darmowe)
setg_account_data = Konto i dane
setg_fuel = Paliwo
setg_alerts = Powiadomienia
setg_appearance = Wygląd i język
setg_ai_version = AI i wersja
set_index_aria = Grupy ustawień
set_fuel_edit_btn = Edytuj rodzaje i ceny paliwa
set_fuel_types_count = {n} rodzaje skonfigurowane
set_theme_current_label = Bieżący motyw
set_theme_change_btn = Zmień motyw
theme_material_desc = Ciemne, tonalne powierzchnie z bursztynowym akcentem (domyślnie).
theme_glass_desc = Matowe, rozmyte panele na tle turkusowo-fioletowego gradientu.
theme_light_desc = Jasne białe karty z ciemnym tekstem — do użytku w dzień.
theme_terminal_desc = Zielony fosfor GitHub Dark, ostre krawędzie, krój monospaced.
set_ai_desc = CarBook posiada silnik AI zarządzany przez serwer oraz samochodową bazę wiedzy działającą automatycznie i bezpłatnie. Własny klucz API jest całkowicie opcjonalny.
set_api_key_label = Osobisty klucz API (opcjonalnie)
set_api_key_placeholder = Pozostaw puste dla darmowego trybu lub wklej własny klucz
set_new_fuel_name = Nowa wartość paliwa
set_test_notif_sent_title = 🔔 Przypomnienie serwisowe CarBook
set_test_notif_sent_body = Alert testowy: wkrótce zalecana wymiana oleju silnikowego!
set_enable_notif_title = 🚗 Powiadomienia CarBook włączone
set_enable_notif_body = Od teraz otrzymasz alerty, gdy zbliża się termin serwisu.
set_notif_perm_hint = Najpierw włącz uprawnienia powiadomień w przeglądarce lub urządzeniu.

# Reports tab additions
rep_total_costs = Łączny koszt serwisu
rep_oem_specs_title = Specyfikacja techniczna i płyny OEM
rep_fetch_ai_btn = Pobierz z AI
rep_no_records = Brak zapisanych serwisów
rep_tire_front_rear = Przód: {front} | Tył: {rear}
rep_part_used = Używana
rep_part_new = Nowa
rep_oem_guidelines = 💡 Wskazówki producenta:

# Maintenance modal service types
maint_service_type_label = Rodzaj usługi
maint_type_oil = Wymiana oleju i filtrów
maint_type_periodic = Przegląd okresowy
maint_type_brakes = Hamulce i klocki
maint_type_tires = Opony i zbieżność
maint_type_repair = Naprawa mechaniczna
maint_type_other = Inne

# Fuel modal placeholders
fuel_select_grade = Wybierz rodzaj paliwa...
fuel_custom_price = Cena własna / inne

# Schedules tab (mark-done confirm & edit hints)
sched_mark_done_confirm = Oznacz "{title}" jako wykonaną przy przebiegu {odo} km dzisiaj?
sched_edit_odo_hint = Wpisz stan licznika z chwili ostatniego wykonania tego serwisu.

# Maintenance modal spare-parts empty state
maint_parts_empty = Nie dodano jeszcze części zamiennych. Użyj "Dodaj część", aby opisać elementy (nowe lub OEM).

# Language short names (endonyms shown on the mobile language button)
lang_short_ar = عربي
lang_short_en = EN
lang_short_pl = PL

# Backup table labels and fuel name placeholder
set_backup_tbl_vehicles = pojazdy
set_backup_tbl_schedules = harmonogramy
set_backup_tbl_service_logs = serwisy
set_backup_tbl_fuel_logs = paliwo
set_fuel_name_placeholder = Gasoline 95 / بنزين 95

# Accessible labels and input examples
aria_dismiss = Zamknij
btn_change_language = Zmień język
ph_make_example = Toyota / Hyundai
ph_model_example = Corolla / Tucson
ph_station_note = Stacja paliw / notatka
ph_workshop = Autoryzowany serwis / warsztat
ph_odo_example = np. 60000
ph_price = Cena

# Failure toasts (a failed action must never read like a success)
err_request_failed = Żądanie nie powiodło się
err_delete_vehicle = Nie udało się usunąć pojazdu
err_delete_fuel = Nie udało się usunąć wpisu paliwa
err_delete_maint = Nie udało się usunąć wpisu serwisu

# Shared transport failure wording
err_http_status = Żądanie nie powiodło się ({status})
err_request_generic = Żądanie nie powiodło się

# 401 envelope message
err_session_expired = Sesja wygasła — zaloguj się ponownie

# Schedules: items with no service record yet
alerts_status_needs_record = Wymagany wpis serwisowy
alerts_needs_record_hint = Dla tego punktu nie zanotowano jeszcze serwisu, więc nie można wyznaczyć terminu. Zapisz serwis lub użyj "Ustaw ostatni serwis", aby podać licznik ręcznie.
alerts_last_done_none = Brak wpisu
alerts_link_badge = Powiązane z wpisem serwisowym
alerts_linked_from_log = Ostatnio wykonano z wpisu serwisowego {date} na {odo} km

# Schedules: adding and removing items
alerts_btn_add_item = Dodaj punkt serwisowy
alerts_add_item_title = Dodaj nowy punkt przeglądu
alerts_item_title_ar_label = Nazwa punktu (arabska)
alerts_item_title_en_label = Nazwa punktu (angielska)
alerts_item_interval_km_label = Interwał w kilometrach
alerts_item_interval_months_label = Interwał w miesiącach (opcjonalnie)
alerts_item_add = Dodaj
alerts_item_added = Punkt dodany do harmonogramu
alerts_item_invalid = Podaj nazwę punktu i interwał w kilometrach większy od zera
alerts_item_badge_custom = Punkt własny
alerts_btn_delete_item = Usuń punkt
alerts_delete_item_confirm = Usunąć punkt "{title}" z harmonogramu przeglądów?
alerts_item_deleted = Punkt usunięty

# Maintenance log linked to preventive items
maint_linked_schedules = {count} punkty harmonogramu zaktualizowano automatycznie z tego wpisu
alerts_filter_needs_record = Brak wpisu
maint_linked_item_label = Powiązany punkt przeglądu
maint_linked_item_auto = Automatycznie z rodzaju serwisu

# Header, account and menus
nav_account = Konto
aria_open_menu = Otwórz menu
menu_signed_in_as = Zalogowano jako {name}

# Language menu
lang_menu_title = Zmień język
aria_language_menu = Dostępne języki
lang_menu_hint = Wybrany język dotyczy interfejsu oraz odpowiedzi asystenta serwisowego.

# Sync chip details and automatic sync
sync_tap_hint = Dotknij, aby zobaczyć szczegóły synchronizacji
sync_details_title = Status synchronizacji
sync_collapse = Ukryj szczegóły
sync_last_at = Ostatnia synchronizacja: {time}
sync_pending = Elementy oczekujące na wysyłkę: {count}
sync_btn_now = Synchronizuj teraz
sync_auto_note = Automatyczna synchronizacja działa po każdym dodaniu lub zmianie oraz po powrocie połączenia.

# APK update channel
update_available_title = Dostępna nowa wersja ({version})
update_available_body = Nowa wersja CarBook jest dostępna. Pobierz i zainstaluj APK, aby uzyskać najnowsze poprawki.
update_btn_download = Pobierz aktualizację
update_btn_later = Później
update_up_to_date = Aplikacja jest aktualna ({version})
update_check_failed = Nie udało się sprawdzić aktualizacji
update_check_btn = Sprawdź aktualizacje
update_current_version = Zainstalowana wersja: {version}
update_integrity_mismatch = Plik aktualizacji nie przeszedł kontroli integralności. Spróbuj ponownie później.
update_progress_downloading = Pobieranie aktualizacji ({percent}%)
update_progress_paused = Pobieranie wstrzymane ({percent}%)
update_progress_verifying = Sprawdzanie pobranego pliku…
update_progress_unknown = Pobieranie…
update_permission_needed = Zezwól CarBook na instalację aplikacji z nieznanych źródeł, aby dokończyć aktualizację.
update_allow_install_btn = Zezwól na instalację
update_install_btn = Otwórz instalator
update_download_failed = Pobieranie w aplikacji nie powiodło się; otwarto przeglądarkę, aby dokończyć.

# Native Android notifications
notif_channel_name = Alerty serwisowe CarBook
notif_status_native = Powiadomienia systemowe są włączone na tym urządzeniu
notif_status_web = Powiadomienia przeglądarki
notif_native_permission_denied = Brak zgody na powiadomienia na tym urządzeniu. Włącz ją w ustawieniach systemowych i uruchom aplikację ponownie.
notif_btn_enable_system = Włącz powiadomienia systemowe

# Widżet ekranu głównego
widget_next_service = Następny serwis
widget_due_in_km = za {km} km
widget_status_ok = W terminie
widget_due_on = termin {date}
widget_no_service_due = Brak zaplanowanych serwisów
widget_avg_consumption = Średnie spalanie
widget_last_fill = Ostatnie tankowanie
widget_description = Następny serwis, przebieg i spalanie jednym spojrzeniem, a przycisk + zapisuje tankowanie
widget_as_of = zaktualizowano {date}
`;

export default plRaw;
