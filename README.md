# Учёт валидаторов

Мини-система учёта и структуризации данных о валидаторах: таблица с раскрывающимися карточками, лог ремонтов, динамический справочник видов ремонта. Чистый фронтенд (HTML + CSS + ES-модули, без сборки) + Supabase (PostgreSQL + Auth). Готово к публикации на GitHub Pages.

## Структура

```
index.html            — разметка (экран входа + рабочая область)
css/styles.css        — оформление
js/config.js          — ⚠ сюда вставляются SUPABASE_URL и SUPABASE_ANON_KEY
js/api.js             — работа с Supabase (вход, CRUD)
js/app.js             — интерфейс и логика
js/utils.js           — вспомогательные функции
supabase/schema.sql   — SQL: таблицы + RLS-политики
```

## Быстрый старт

### 1. Создайте таблицы и политики безопасности
1. Создайте проект на [supabase.com](https://supabase.com).
2. **SQL Editor → New query**, вставьте содержимое `supabase/schema.sql`, нажмите **Run**.
   Скрипт создаёт `validators`, `repair_types`, `repair_logs`, включает RLS и оставляет доступ только роли `authenticated`.

### 2. Вставьте URL и ANON_KEY
Откройте **Project Settings → API** и скопируйте:
- **Project URL** → `SUPABASE_URL`
- **anon public** key → `SUPABASE_ANON_KEY`

Вставьте в `js/config.js`:
```js
export const SUPABASE_URL = 'https://abcdxyz.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
```
> Только anon-ключ! `service_role` ключ в репозиторий класть нельзя. Anon-ключ публичный по дизайну — защиту данных обеспечивает RLS.

### 3. Отключите саморегистрацию и создайте первого пользователя
1. **Authentication → Sign In / Providers → Email** (в старом интерфейсе: *Authentication → Providers → Email*): выключите **Allow new users to sign up** — иначе любой, знающий anon-ключ, сможет зарегистрироваться и получить доступ.
2. **Authentication → Users → Add user → Create new user**:
   - **Email:** `admin@validators.local` (логин + `@validators.local`)
   - **Password:** ваш пароль
   - отметьте **Auto Confirm User**
3. В приложении входите с именем **`admin`** и этим паролем.

Каждый следующий пользователь создаётся так же: логин `ivanov` → email `ivanov@validators.local`.
Логин — латинские буквы, цифры и `. _ -`.

> Если Supabase не принимает домен `.local`, поменяйте `LOGIN_EMAIL_DOMAIN` в `js/config.js` (например, на `validators.example.com`) и создавайте пользователей с тем же доменом.

### 4. Публикация на GitHub Pages
1. Загрузите содержимое папки в репозиторий (ветка `main`).
2. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/ (root)`**.
3. Через минуту сайт откроется по адресу `https://<user>.github.io/<repo>/`.

Локальный запуск (ES-модули не работают с `file://`):
```bash
python3 -m http.server 8080   # затем http://localhost:8080
```

## Как это работает

- **Вход:** логин преобразуется в `login@validators.local`, дальше стандартный `signInWithPassword` Supabase Auth. Пока сессии нет, интерфейс данных не отображается и ничего не запрашивается.
- **Таблица:** строка = валидатор (серийный номер, подразделение, IP, прошивка, сводка по ремонтам). Стрелка слева (или клик по строке) раскрывает карточку с полными данными, редактированием, удалением и логом ремонтов.
- **Пин-код:** скрыт по умолчанию, кнопки «глаз» и «копировать».
- **Поиск:** по всем полям (кроме пин-кода) или по выбранному; сортировка по клику на заголовок.
- **Виды ремонта:** в окне «Добавить ремонт» — пункт «＋ Создать новый вид ремонта…» (или кнопка «+»), поле названия и «Ок». Новый вид сохраняется в `repair_types` и доступен всем валидаторам.

## Замечания по безопасности

- В репозитории нет паролей, пин-кодов, данных валидаторов и `service_role`-ключа.
- Пин-коды хранятся в БД открытым текстом (они должны отображаться в интерфейсе), защищены RLS + аутентификацией. Для повышения защиты можно включить MFA и ограничить пользователей.
- Проверить RLS: в SQL Editor выполните `select tablename, rowsecurity from pg_tables where schemaname='public';` — у всех трёх таблиц должно быть `true`.
