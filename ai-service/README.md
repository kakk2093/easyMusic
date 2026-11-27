# easyMusic AI — необязательный локальный сервис

Помощники на нейросетях для easyMusic. Работают **только на этом компьютере**:
ни звук, ни описания никуда не отправляются. Приложение полностью работает и
без сервиса — тогда вкладка AI просто подсказывает, как его запустить.

| Что | Модель | Где в приложении |
|-----|--------|------------------|
| Поиск сэмплов по описанию («тёплая бочка 909») | CLAP (`laion/clap-htsat-unfused`) | кнопка **AI** у поиска в панели Library |
| Разделение песни на стемы: барабаны, бас, прочее, вокал | Demucs (`htdemucs`) | вкладка **AI** |
| Генерация лупа по описанию в темпе и тональности песни | MusicGen (`facebook/musicgen-small`) | вкладка **AI** |

Результаты попадают в библиотеку (группы «AI stems», «AI loops»). В песню
ничего не попадает само: на пэд, в слайсер или в корзину решает автор.

## Установка (Windows, Python 3.12, видеокарта NVIDIA)

```powershell
cd ai-service
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
# PyTorch с CUDA (~2.5 ГБ):
.venv\Scripts\python -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu126
.venv\Scripts\python -m pip install -r requirements-ml.txt
# Demucs без его старого ограничения версии torchaudio (звук читаем сами):
.venv\Scripts\python -m pip install --no-deps demucs==4.0.1
```

Веса моделей скачиваются при первом использовании в кэш Hugging Face / torch
(всего около 2.5 ГБ): CLAP ~0.6 ГБ, MusicGen small ~1.2 ГБ (на GPU в float16),
Demucs ~0.1 ГБ.

## Запуск

```powershell
cd ai-service
.venv\Scripts\python -m easymusic_ai
```

Сервис слушает `http://127.0.0.1:8765` (только этот компьютер) и принимает
запросы только со страницы easyMusic (`localhost:5173` и т.п.). В приложении:
вкладка **AI** → **Connect**.

Без видеокарты и без PyTorch можно проверить связку с «игрушечными» моделями:

```powershell
$env:EASYMUSIC_AI_FAKE = "1"; .venv\Scripts\python -m easymusic_ai
```

Настройки через переменные окружения: `EASYMUSIC_AI_PORT`, `EASYMUSIC_AI_HOST`,
`EASYMUSIC_AI_CACHE` (папка для результатов и индекса, по умолчанию
`~/.easymusic-ai`), `EASYMUSIC_AI_ORIGINS` (дополнительные адреса страницы через
запятую), `EASYMUSIC_AI_FAKE=1`.

## Видеопамять 4 ГБ

В памяти видеокарты одновременно живёт только одна модель: запрос к другой
выгружает предыдущую. Demucs режет песню на куски по ~8 с, MusicGen работает в
float16. Без CUDA всё работает на процессоре, но медленно.

## Поиск по описанию

На вкладке AI укажите **полный путь** к папке сэмплов и нажмите **Index**.
Сервис один раз «слушает» первые 10 секунд каждого файла и запоминает их
(повторная индексация обрабатывает только новые и изменённые файлы). Если в
панели Library открыта та же папка, найденное — это ваши файлы библиотеки; иначе
файлы отдаются сервисом. Индекс лежит в `~/.easymusic-ai/index-*.npz`.

## API

| Метод | Путь | Что |
|-------|------|-----|
| GET | `/health` | состояние, устройство, проиндексированная папка |
| POST | `/index` `{folder}` | построить индекс папки (задание) |
| GET | `/search?q=&k=` | найти сэмплы по описанию |
| GET | `/library/file?path=` | файл из проиндексированной папки |
| POST | `/separate` (multipart `file`) | разделить на стемы (задание) |
| POST | `/generate` `{prompt, seconds, seed}` | сгенерировать луп ровно `seconds` секунд (задание) |
| GET | `/jobs/{id}` | статус задания: `queued` / `running` / `done` / `error`, прогресс |
| GET | `/jobs/{id}/files/{name}` | результат задания (WAV 24 бит, 44.1 кГц) |

Задания выполняются по одному (видеокарта одна). Последние 50 хранятся в кэше.

## Тесты

```powershell
.venv\Scripts\python -m pytest
```

Тесты идут на игрушечных моделях: без PyTorch, видеокарты и скачиваний.
