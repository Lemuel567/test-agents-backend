# SENTINEL

Hand in an app and get a report of its flaws in 12 fields, from security to accessibility. Each flaw comes with where it is, why it matters and how to fix it.

You can hand in:

- a **ZIP file or a folder** with the code
- a link to a **public GitHub project**
- the **address of a live site**, alone or together with the code

This is the engine and the server. The web pages are in [test-agent-frontend](https://github.com/Lemuel567/test-agent-frontend).

![A report in SENTINEL](https://raw.githubusercontent.com/Lemuel567/test-agent-frontend/main/docs/report.png)

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.13 or newer, and Git.

**1.** Get both parts, next to each other:

```bash
git clone https://github.com/Lemuel567/test-agents-backend.git
```

```bash
git clone https://github.com/Lemuel567/test-agent-frontend.git
```

**2.** Build the web pages:

```bash
cd test-agent-frontend
```

```bash
npm install
```

```bash
npm run build
```

**3.** Start SENTINEL:

```bash
cd ../test-agents-backend
```

```bash
npm install
```

```bash
npm start
```

**4.** Open <http://localhost:4000> and make an account. It only exists on your own computer.

To check an app that runs on your computer, such as `http://localhost:3000`, start it with `npm run start:local` instead.

**Get a newer version:** stop SENTINEL with Ctrl+C, and run this in each of the two folders. Then do steps 2 and 3 again. Your account, reports and answers stay.

```bash
git pull
```

## What it checks

| Field | The question it answers |
|---|---|
| Security | Could someone break in, steal data or take over accounts? |
| Privacy | Is people's personal data handled carefully? |
| Third-party packages | Are the packages, languages and databases the app relies on safe and up to date? |
| Bugs and reliability | Will it crash, hang or do the wrong thing? |
| Completeness | Is everything on it finished, and does every button do something? |
| Speed | Is it fast, and will it stay fast with more users? |
| Accessibility | Can everyone use it, including people with disabilities? |
| Mobile, links and search | Does it work on phones, and can people find it? |
| Code quality | Is the code easy to read and change? |
| Structure | Is the app organised so it can grow? |
| Automated tests | Would you find out quickly if something broke? |
| Docs and setup | Could another developer run it from scratch? |

**Languages.** How deep it looks depends on the language:

| Languages | What is done |
|---|---|
| JavaScript, TypeScript, Python, PHP, Java, Kotlin, C#, Go, Ruby | What a visitor sends is followed through functions and files to the place where it does harm |
| HTML, CSS, Vue, Svelte, Astro, and pages made with templates such as Blade, Jinja, ERB, JSP, Razor and EJS | Read completely |
| SQL files and the tables that the code describes | Read completely |
| Dart and Swift | Phone app checks, and a search for risky patterns |
| C, C++, Rust and Scala | A search for a few well-known mistakes |
| Anything else | Not read. The report says so, and gives no score when that is most of the app |

**Kinds of apps.** Besides websites and servers, it knows these:

- **Phone apps** for Android and iPhone, also made with Flutter or React Native: logins kept on the phone, open parts, missing permissions, and what the app stores ask for
- **AI features:** who can read the key, what a visitor can make the model do, and who pays for endless questions
- **APIs,** including GraphQL: every address, and whether it asks for a login (see the table below)
- **Servers and cloud accounts:** Docker, Kubernetes, Terraform, CloudFormation, nginx, Apache and GitHub Actions

**Unfinished parts.** SENTINEL also finds what is not finished yet: forms that go nowhere, buttons and links that do nothing, a "Thank you!" although nothing was sent, empty pages, filler texts and pages that a template brought along.

**Live sites.** SENTINEL opens the pages and reads the scripts that a site gives to every visitor. Many sites are built with React, Vue or something similar, and their pages only come to life through these scripts. A build tool has packed them. SENTINEL reads the original files if the site hands them out, and otherwise makes the packed scripts readable again. So it can find dead buttons, forms that go nowhere, passwords in scripts and much more without the code of the app. What the server does stays hidden. For that, hand in the code too.

**Addresses.** SENTINEL lists the addresses that a server answers, and says which ones open without a login. For this it has to know the framework:

| Language | Frameworks |
|---|---|
| JavaScript, TypeScript | Express, Fastify, Koa, Hono, Elysia, hapi, Polka, Restify, Oak, NestJS, AdonisJS, LoopBack 4, routing-controllers, tsoa, InversifyJS, Next.js, SvelteKit, Nuxt, Remix, Astro, tRPC, and servers written with plain Node.js, Deno or Bun |
| Python | Django (also with REST framework or Ninja), Flask (also with RESTful, RESTX or Smorest), FastAPI, Starlette, Litestar, Sanic, Quart, aiohttp, Tornado, Falcon, Bottle, Pyramid, Connexion, Odoo |
| PHP | Laravel, Lumen, Slim, Symfony, API Platform, CodeIgniter, Yii, CakePHP, Laminas, Phalcon, Flight, Fat-Free, Leaf, small and home-made routers, and pages in plain PHP |
| Java, Kotlin | Spring, Micronaut, JAX-RS (Dropwizard, Quarkus), Vert.x, Play, Javalin, Spark, servlets, Ktor |
| C# | ASP.NET: controllers, minimal APIs, Razor Pages, Blazor, Web Forms, and Carter |
| Go | net/http, gorilla/mux, chi, gin, echo, fiber, httprouter, Iris, Hertz, Buffalo, Revel |
| Ruby | Rails, Sinatra, Grape |
| Cloud functions | AWS Lambda, Azure, Cloudflare, Firebase, Google Cloud, Netlify, Supabase, Vercel |

An app made with another framework still gets all the other checks, and the report names about 60 other frameworks when it sees them, so you know that nobody has checked their addresses.

**Packages.** The packages of JavaScript, Python, PHP, Java, Kotlin, .NET, Go, Ruby, Rust, Dart and Swift apps are looked up in public databases of known security problems. So are well-known libraries that pages load by themselves, such as an old jQuery, also on a live site. A problem in a tool that only helps to make the app, such as `react-scripts` or `eslint`, counts as low, because the finished app runs without it. The report also names packages whose licence can ask for the source code of your app, or for money.

**How sure it is.** Every finding says so: *Confirmed*, *Likely* or *Check by hand*. Under each one you can say "Right", "Wrong" or "Fine in my app". What is wrong or fine stays out of the score, also in later reports of the same app.

## What is in a report

- **A score for each field,** and one for the whole app. No score is better than the worst flaw allows: at most 39 with a critical flaw, 69 with a high one and 89 with a medium one, and each further flaw costs a few points more. An app with many unfinished parts gets at most 59. An app without any tests gets at most 20 for its tests. A field gets no score when its most important check could not run, for example without internet.
- **No score for a live address alone.** From outside, SENTINEL only sees what visitors see. Hand in the code too to get a score for the whole app.
- **Flaws that make each other worse.** Endless tries at a login are bad. Together with short passwords they are much worse.
- **Every flaw,** with the lines of code, a fix, often an example in the language of your app, and a button that copies it all as a task for a developer or an AI coding helper
- **Things to try yourself.** Some flaws only show up when a person uses the app, such as paying less than an order costs. The report lists tests that fit the app, with the steps and what should happen.
- **What changed** since the last check of the same app
- **What was checked and what was not,** and why

It can be printed, saved as a PDF or downloaded as text. The page `/example` shows a whole report without an account.

## Teach it

SENTINEL learns from people's answers how sure it should be about a kind of flaw. This happens on the computer that it runs on, and costs nothing.

1. **Allow it.** Tick "SENTINEL may learn from my answers about this app", when you hand in an app or at the end of its report. Otherwise your answers only count in your own report.
2. **Answer.** Open a finding and say "Right" or "Wrong". "Fine in my app" teaches nothing, because the flaw is there.
3. **It takes an exam.** Every app takes a turn: SENTINEL learns from the other apps only, and is then asked about this one. A lesson passes when it makes fewer mistakes than SENTINEL does without it.
4. **You decide.** The page "What it learned" shows the lessons that passed. None is used before you say so, and you can stop using it at any time.

Expect to need the same answer about the same kind of flaw, in the same programming language, in 4 or 5 apps. When people do not agree, it takes more.

A lesson turns "Confirmed" or "Likely" into "Check by hand", or "Check by hand" into "Likely", and the finding says why. It never hides a flaw and never changes how serious it is. A critical or high-risk flaw is only played down when nobody ever said that it was right.

**Did it miss a flaw?** Write it down at the end of the report. SENTINEL cannot make new rules by itself, but the page "What it learned" keeps the list, and turns each note into a task for a developer or an AI coding helper.

## Let an AI model read the code

SENTINEL works with fixed rules. An AI model can also read an app the way a person does, and find flaws for which there is no rule. It is an extra: there is none until you set it up, and then it only reads an app when the person who hands it in ticks the box for it.

### With Google, for free

1. Open [Google AI Studio](https://aistudio.google.com/apikey), sign in and accept the terms. Often a key is already there. If not, click **Create API key**. If you use your key for something else too, make a new one in a new project, because Google counts the free limit for each project. You do not need a bank card.
2. Copy the key and keep it to yourself. Put it into the settings as `GEMINI_API_KEY`: at Render under **Environment**, on your own computer in the file `.env`.
3. Start SENTINEL again. Open the page "Account" and click **See if it works**.

Know this before you start:

- **On the free plan, Google may use the code to improve its products, and people there may read it.** So it is not for code that has to stay secret. [Google's terms](https://ai.google.dev/gemini-api/terms) say this.
- You have to be 18 or older. In the European Economic Area, Switzerland and the United Kingdom, Google does not allow the free plan for a server that other people use.
- Google looks at where the server stands, and it does not answer everywhere. **See if it works** on your account page tells you. If it does not answer, use [another service](#with-another-service).
- At first, only the owner of the server can use it. With `AI_FOR=everyone`, everybody with an account can, for 3 apps a day each.
- The free plan only allows a few questions a day. When the limit of one model is used up, SENTINEL goes on with the next free one. When all of them are used up, the report says so, and everything else in it still works.

### With a model on your own computer

Then the code stays on your computer. It needs a strong one: at least 16 GB of memory, better a graphics card with that much. Without such a card, reading a small app takes between half an hour and two hours. And a small model adds little to what the rules find, see [the numbers](#with-an-ai-model).

1. Install [Ollama](https://ollama.com) and get a model: `ollama pull gpt-oss:20b`
2. Open the settings of Ollama and set the context length to at least 32k. Otherwise the model only sees the beginning of an app.
3. Put this into the file `.env` and start SENTINEL again:

```bash
AI_URL=http://localhost:11434/v1
AI_MODEL=gpt-oss:20b
```

### With another service

Other programs and services work too, as long as they understand the common format for chats (`/v1/chat/completions`). They need the same two settings with their own address and model. A service on the internet also needs its key in `AI_KEY`. Take a model with a context length of at least 128k, and read what the service may do with the code.

### What it gets to see

- The files that say most about how the app works: at most 450,000 characters for a service on the internet, and 120,000 for a model nearby. The report says how many files that were.
- SENTINEL first hides the passwords, keys, email addresses and phone numbers that it recognises, and leaves out the rows of tables. It can miss an unusual one, and it does not recognise names or other private things in the code.
- Files such as `.env`, tests, installed packages and pictures are not sent.

### How its answers are checked

An AI model can be wrong and can make things up. So:

- Each flaw has to point to a line that is really in the app. Otherwise it is left out.
- What the rules of SENTINEL have found already is left out, also when the model says it in other words.
- The model gets everything a second time and has to say what holds. What it takes back is left out. What it still agrees with is marked "Likely" if the code that it saw is enough to tell, and "Check by hand" if not. From a model on your own computer, everything is marked "Check by hand". Nothing that only an AI model found is called "Confirmed" or "Critical".
- Sometimes the second look is not possible, for example because the free limit is used up. Then only the flaws count about which the model was sure, and the report says at each of them that the second look is missing.
- It also looks at the serious findings of the rules. Its opinion stands next to them and can make SENTINEL a little more or less sure. It never hides one.

On the command line, add `--ai`.

## How well it finds flaws

In December 2026, the rules were improved with public examples whose right answers are known. SENTINEL learned from one half of them. The other half stayed closed until the end and was the exam:

| Exam | Flaws found before | Flaws found now | Safe code called a flaw |
|---|---|---|---|
| Small Java programs from the [OWASP Benchmark](https://owasp.org/www-project-benchmark/): 684 with a flaw, 670 without | 41% | 96% | 0% (before: 23%) |
| Small Python programs from the same project: 223 with a flaw, 377 without | 40% | 97% | 1% (before: 22%) |
| 97 real security holes in JavaScript projects, from the [OpenSSF CVE Benchmark](https://github.com/ossf-cve-benchmark/ossf-cve-benchmark) | 27% | 40% | Not measured. 18 of these places are still reported after their repair (before: 17) |

"Found" also counts what is marked "Check by hand". The small programs look much alike, so they are easier than real apps. The real holes show better what to expect: more than half of them are still missed. Most of these projects are libraries, where it is harder to see what comes from a visitor.

### A trial with real apps

After the training, SENTINEL checked 66 apps that it had never seen. In 61 of them, every serious warning ("critical" or "high") was then compared with the code, one by one. Warnings about known problems of packages are not counted, because they come from public databases.

| Apps | Right | Arguable | Wrong |
|---|---|---|---|
| 6 practice apps with flaws on purpose | 63 | 4 | 3 |
| 23 small apps with flaws on purpose | 31 | 1 | 10 |
| 16 real apps, most of them large | 24 | 9 | 46 |
| 16 other real apps, after fixing what the first ones showed | 22 | 13 | 27 |

The makers of the first 29 apps say which flaws they built in. SENTINEL found 87 of these 184 flaws (47%). In five other practice apps, it found 48 of 143 (34%).

What this means for your app:

- **A small app of your own:** most serious warnings are right.
- **A large app that others look after well:** only about every third serious warning is right. Look at each one before you change something.
- **No warning does not mean no flaw.** More than half of the flaws were missed.

The trial also showed why SENTINEL was wrong, and most of these reasons are fixed now. In the last 16 apps, 20 of the 27 wrong warnings are gone and all 22 right ones are still there. That is no new exam, because these apps are known now.

### Small apps of students

Twelve small apps that students and beginners had put on GitHub, such as quizzes, attendance lists and money diaries, were a harder exam. SENTINEL had never seen them. An AI helper first read their code like a tester and wrote down 168 flaws of all kinds, from open databases to labels without a field. Then the list was compared with the reports:

| | Flaws found |
|---|---|
| Before the checks for unfinished parts and typical beginner mistakes | 54 of 168 (32%) |
| With them | 64 of 168 (38%) |

So in a small app of your own, expect SENTINEL to find about 4 of 10 flaws. What it misses most often are mistakes in the idea of the app, for example a result that is lost when somebody closes the page. The missed flaws led to more checks since then, but they are not counted here, because these apps are known now.

And how often is a serious warning right? In 17 student apps that SENTINEL had never seen, each of the 251 serious warnings was compared with the code:

| Apps | Right | Arguable | Wrong |
|---|---|---|---|
| 7 student apps | 128 | 5 | 12 |
| 10 other student apps, after fixing what the first ones showed | 89 | 7 | 10 |

So in a small app, almost 9 of 10 serious warnings are right. Two of the apps gave more than half of the warnings, because they repeat the same mistake in many places. The causes of the 22 wrong ones are fixed now. That is no new exam either.

### With an AI model

An AI model read four of these student apps as well. It was a small free one (gpt-oss-20b) on a computer without a graphics card. Each of its 25 findings was compared with the code:

| What the model found | Findings |
|---|---|
| Real flaws that the rules had missed | 2 |
| Flaws that the rules had found already | 10 |
| Arguable | 4 |
| Wrong | 9 |

So a small model adds little. In these four apps, the rules had missed 9 flaws from the list, and the model found none of them. Since then, SENTINEL leaves out what its rules have found already, and marks everything from a model on your own computer "Check by hand".

The models of Google are larger. They were not measured, because that needs a key from Google.

## What it does with an app

- **It reads code and never runs it.** Nothing from an app is installed or started. The upload is deleted as soon as its check ends. Only the report is kept, with a few lines of code around each flaw. Passwords and keys that SENTINEL recognises in them are blanked out.
- **It looks at live sites and never attacks them.** It opens up to 30 pages, 5 a second at most, and reads the scripts and styles that they load. All in all it sends at most 400 requests. It sends no forms, guesses no passwords and follows no links that could change something. People have to confirm that a site is theirs or that they may check it.
- **It only learns when you allow it.** It then uses your answers, the kind of flaw, how sure it was and the programming language. No code and no names of files. The answers are deleted together with the report.
- **It sends out very little.** Names and versions of packages and libraries go to the npm registry, PyPI and the OSV database, to look up known security problems. For a Spring Boot app, its version goes to Maven Central (or to Google's copy of it), to find out which packages it brings in. Code never leaves the computer that SENTINEL runs on, unless you [let an AI model read it](#let-an-ai-model-read-the-code).

## What it cannot do

No tool finds every flaw. A good score means that nothing was found in what could be checked.

- It cannot know your business rules, such as who is allowed to see what. It does point out addresses without a login check, records without an owner check, and prices, payments and roles that the browser decides about. The rest is in the list of things to try yourself.
- It reads the current files, not the history of the project.
- It does not know every language. Look at "What was checked" in the report to see what it left out.
- It does not try out attacks, it does not start phone apps, and it does not test how an app copes with many visitors.
- For an app that handles money, health or other sensitive data, also have a person test it.

## Browser checks

For live sites, SENTINEL also opens the pages in a real browser. That finds errors on the page, accessibility problems and pages that do not fit on a phone. It uses Chrome or Edge when one of them is installed. Without a browser the other checks still run, and the report says what was left out.

To give it a browser of its own:

```bash
npx playwright-core install chromium
```

If the report says that the browser could not start safely, SENTINEL probably runs in a container or as the administrator, where the browser's own protection cannot be used. It is best to run it as an ordinary user. In a container that is used for nothing else, you can switch that protection off with `SENTINEL_BROWSER_NO_SANDBOX=1`.

## Without the web pages

Check a folder, a ZIP file or a public GitHub project from the command line:

```bash
npm run check -- ../my-app --out report.md
```

Check a live site. `--mine` confirms that it is yours or that you may check it:

```bash
npm run check -- --site https://my-app.com --mine
```

`--fail-on high` ends with exit code 1 when something at least that serious was found, which is handy in automatic builds. What SENTINEL learned is not used here. `npm run check -- --help` lists the other options.

## Settings

All settings are optional. Copy `.env.example` to `.env` to change one. The file explains each of them.

| Setting | What it does | Normally |
|---|---|---|
| `PORT`, `HOST` | Where the server listens | `4000`, `127.0.0.1` |
| `PUBLIC_URL` | The public address, when it runs behind a proxy | Render fills it in |
| `DATA_DIR` | Where accounts and reports are kept | `./data` |
| `DATABASE_URL` | A Postgres database that keeps them instead. The address holds a password | |
| `TRIAL_DATABASE_URL` | One that is deleted after 30 days. Everything moves from there when `DATABASE_URL` is added | Render fills it in |
| `DATABASE_MB` | How large this database may become, in MB | `450` |
| `FRONTEND_DIR` | The built web pages | `../test-agent-frontend/dist` |
| `ALLOW_LOCAL_SITES` | `1` allows checks of sites on this computer and in the local network | off |
| `CLOSE_SIGN_UP` | `1` stops new people from making an account | off |
| `OWNER_EMAIL` | On a server for several people: whose account decides which lessons are used | |
| `MEMORY_MB` | How much memory SENTINEL may use, in MB. The limits for checks and uploads follow from it | what is there |
| `MAX_RUNNING` | How many checks run at the same time | `2`, with little memory `1` |
| `MAX_MINUTES` | After how many minutes a check is stopped | `6`, on Render `14` |
| `UPLOAD_DIR` | Where uploads wait for their check | in `DATA_DIR` |
| `LOCK_CHECKS` | `1` locks each check in, so that it can only read the app and SENTINEL's own program. Browser checks do not work then | off, in the container `1` |
| `SENTINEL_BROWSER` | The browser for live sites | the one it finds |
| `GEMINI_API_KEY` | A key for Google's AI models, which can then read apps too. It is as secret as a password | |
| `AI_URL`, `AI_MODEL`, `AI_KEY` | Another AI model: the address of its service, its name and the key | |
| `AI_FOR` | Who may use the AI model: `owner` or `everyone` | `owner`, on your own computer everyone |
| `AI_MINUTES` | How many minutes it gets for an app, on top of `MAX_MINUTES` | `6`, for a model on your own computer `60`, on Render `0` |

## Put it online

The `Dockerfile` puts the engine and the web pages in one container. It runs at any hosting company that takes containers, and a server with 512 MB of memory is enough. Accounts and reports are kept on a disk of that server or in a Postgres database.

### For free, with Render

[Render](https://render.com/docs/free) runs SENTINEL and gives it a free database for the accounts and reports. You only need a GitHub account.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Lemuel567/test-agents-backend)

1. Click this button and sign in with your GitHub account. Render reads the file `render.yaml` and only asks for a name, which can be anything. Then click **Deploy Blueprint**. After some minutes SENTINEL is online, at an address that ends in `.onrender.com`.
2. Open this address and make your own account before you tell others. Then open the service `sentinel` at Render, go to **Environment** and add `OWNER_EMAIL` with the email address of this account. This account decides which lessons are used, and reads the notes about missed flaws. Its page "Account" then says that you are the owner.
3. If you want an AI model to read apps too, add `GEMINI_API_KEY` in the same place. [This is how you get one for free](#with-google-for-free), and what Google may do with the code.

Render gives each account only one free database. If you already use yours for something else, this needs another account.

**Render deletes its free databases after 30 days,** together with all accounts and reports. SENTINEL shows the last day to everybody. To keep them, give SENTINEL a database that lasts before that day comes. [Neon](https://neon.com/pricing) has free ones:

1. Make an account at [neon.com](https://neon.com) with your GitHub account. Make a project there, and choose AWS Europe (Frankfurt) as the region.
2. Click **Connect** in the project and copy the address of the database. It starts with `postgresql://` and holds a password, so do not show it to anyone.
3. Open the service `sentinel` at Render, go to **Environment**, add `DATABASE_URL` and paste the address there. SENTINEL starts again and takes all accounts and reports along by itself.

To put a newer version online:

1. Open the service `sentinel` at Render and go to **Deploys**.
2. Click **Manual Deploy**, then **Deploy latest commit**.
3. Wait until the newest line in the list has the word **Live**. Until then, it stands next to the old version, which keeps running.

When Render [is connected to your GitHub account](https://render.com/docs/git-provider), every change on `main` goes online by itself. The web pages are fetched again each time, so a change in `test-agent-frontend` alone needs the click as well.

### On a server of your own

You need Docker, and a web server that adds HTTPS, such as Caddy or nginx.

```bash
docker build -t sentinel https://github.com/Lemuel567/test-agents-backend.git#main
```

```bash
docker run -d --name sentinel --restart unless-stopped -p 127.0.0.1:4000:4000 -v sentinel:/data -e PUBLIC_URL=https://sentinel.example.com sentinel
```

Put your own address in `PUBLIC_URL`. Let the web server pass requests on to port 4000, accept uploads of 100 MB, and add the visitor's address to the header `X-Forwarded-For`. Without this header, the limits against guessing passwords count for all people together. Then make your own account and set `OWNER_EMAIL`, as above.

At another hosting company, attach a disk at `/data` or set `DATABASE_URL`. Otherwise all accounts and reports are gone after the next update.

### What is different online

- **A free server sleeps when nobody uses it.** That happens after 15 minutes. The next visitor waits about a minute until it is awake. In one month, all free servers of a Render account together can run for 750 hours, which is enough for one.
- **A free server is slow.** It has a tenth of a processor. A small app takes half a minute to a minute, and a large one several minutes. When a very large app takes too long, the last checks are left out, and the report says which.
- **It fits itself to the server.** With less than 1.5 GB of memory it runs one check at a time and takes uploads of up to 25 MB, otherwise two and 100 MB. Very large apps may need more memory than there is. Then some checks are left out as well.
- **There are limits for each person:** 3 open checks, 60 checks an hour and 100 reports. A single check stops after 6 minutes, and on Render after 14.
- **Live sites are visited without a browser.** What only a browser can see, such as pages that do not fit on a phone, is listed as not checked.
- **A lost password cannot be replaced yet,** because SENTINEL sends no emails. Someone who still knows it can change it on the page "Account".
- **Everybody can make an account.** Set `CLOSE_SIGN_UP=1` when it is not meant for everybody.
- **Each check is locked in.** It can only read the app and SENTINEL's own program. It cannot read the accounts, write files or start other programs.

Keep a copy of the data folder or of the database. It holds all accounts and reports. Stop SENTINEL before you copy the folder. Only run one copy of the server, because the list of waiting checks is in its memory. Leave `ALLOW_LOCAL_SITES` off, so that nobody can look into your own network.

## For developers

```bash
npm test
```

The tests need no internet. The browser tests are skipped when no browser is installed. The container has a test of its own:

```bash
docker build -t sentinel .
```

```bash
SENTINEL_IMAGE=sentinel npm test
```

The tests of the server use a file for the accounts. With the address of a Postgres server they use that instead, and each test makes a database of its own there:

```bash
TEST_DATABASE_URL=postgresql://postgres:password@localhost:5432/postgres npm test
```

| Folder | What is in it |
|---|---|
| `src/checks` | The checks, one file for each subject. When one gets stuck on an app, it is left out and the report says so |
| `src/rules` | What the report says about each kind of flaw: severity, reason, fix and example. The examples for each language and framework are in `src/rules/examples` |
| `src/engine` | Reading apps, visiting sites, scoring and building the report |
| `src/engine/learn.js` | How answers become lessons, and the exam |
| `src/ai` | The AI model: which files it gets, what is hidden, the questions, and how its answers are checked |
| `src/routes`, `src/app.js` | The server and its addresses |
| `src/db.js`, `src/storage` | Accounts, reports and answers, in a file or in Postgres |
| `Dockerfile`, `container`, `render.yaml` | The container for a server on the internet, and the setup for Render |

To add a check, describe the flaw in `src/rules`, report it from a file in `src/checks`, and add a test with one flawed and one clean example. A test fails when a rule is incomplete or never used.

The dates on which versions of languages, frameworks, databases and systems stop getting security updates are in `src/checks/packages/ends.js`. Add the new versions once or twice a year. A version that is missing there is never reported as old. The libraries that are known by their file or their address are in `src/engine/libraries.js`.
