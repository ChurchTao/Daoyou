# AGENTS.md

AI agents should read this first. Keep changes small, project-specific, and backed by code facts.

## Project Snapshot

- NestJS框架代码迁移与pnpm/Turborepo工具链切换完成：开发／构建入口为`apps/api/src`，Docker运行其部署产物，旧Hono入口、路由和依赖已移除；特殊数据／发布验收仍有未完成项，尚未部署生产。进度和验收见`docs/nestjs-migration.md`。使用Nest Controller、Guard、Zod Pipe、Filter和构造器注入，不恢复Hono兼容路由层。

- This repo is `NestJS + React SPA`, not Next.js or SSR.
- Runtime stack: Node.js 24, NestJS 12 (Express/native ws), pnpm + Turborepo tooling, React 19, React Router 8, Vite, Tailwind CSS 4, PostgreSQL, Drizzle ORM, Better Auth, Redis, NATS, AI SDK.
- Use the pinned `pnpm` version and `pnpm-lock.yaml` for development and deployment. Do not introduce Bun/npm/yarn lockfiles. Turborepo orchestrates package builds and typechecks; turbo watch rebuilds dependencies and restarts persistent development tasks.
- pnpm workspaces: `apps/api`, `apps/web`, and six compiled libraries under `packages/*`. The dependency graph and acceptance gates are in `docs/architecture-boundaries.md`. Each owns its runtime dependencies; root owns lint/test/maintenance tooling. Libraries must not import either app; apps consume package exports. The old shared workspace is removed. ESLint (Web/packages/tools) and Oxlint (API) check code correctness; migration-only import restrictions and the package-boundary script are retired. Keep the dependency direction above as an architecture convention.
- Path aliases are `@app` -> `apps/web/src` and `@server` -> `apps/api/src`. `@daoyou/*` libraries resolve through workspace package exports (no source alias bypass); library-internal imports use relative source paths rather than their own dist exports.
- Public package APIs use business subpaths with explicit named exports in `src/public`; small modules with intentional loading boundaries may remain direct exports. Do not add wildcard exports or a package-wide barrel. Keep lightweight models/helpers separate from complete validators and content registries. `game-content/authoring/*` is for content validation tests and maintenance tools, not application/runtime imports. See the public API policy in `docs/architecture-boundaries.md`.

## Key Directories

- `apps/api/src/main.ts`: Node/Nest entrypoint, HTTP/WS adapters and shutdown coordination; runtime module owns cron and messaging lifecycle.
- `apps/api/src`: Nest feature modules. Each feature owns its `application/` implementations (sects uses `organization/`); player owns state coordination, runtime owns jobs/message composition, and `lib` retains shared infrastructure.
- `apps/web/src`: React SPA routes, layouts, game shell, UI, hooks, providers.
- `packages/constants/src`, `packages/game-domain/src`, `packages/combat-core/src`, `packages/game-content/src`, `packages/game-rules/src`, `packages/contracts/src`: vocabulary, models, core, content, rules and protocols. Follow the dependency graph and acceptance checklist in `docs/architecture-boundaries.md`.
- `apps/api/src/lib/drizzle/schema.ts`: Drizzle schema for `wanjiedaoyou_*` business tables.
- `drizzle/`: Drizzle SQL migrations and snapshots.
- `drizzle-auth/`: independent Drizzle migrations and snapshots for the fixed `better_auth` schema.
- `docs/`: design and architecture notes; verify against current code before treating old docs as current truth.
- `.agents/skills/`: project-specific AI skills. Use the matching skill before editing that area.

## Commands

```bash
pnpm install
pnpm run dev
pnpm run prd
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run db:migrate
```

- `dev[:api|:web]` selects `env/local.env`; `prd[:api|:web]` selects `env/staging.env`. Node/Nest explicitly loads the selected file; maintenance scripts use `node --env-file=... --import tsx`.
- `pnpm run build` uses Turbo to build the independent API and Web packages; Nest CLI 12 builds `apps/api` with its default tsc builder; libraries are compiled in dependency order with tsc and export JavaScript/declarations from dist; Vite builds `apps/web`. Preserve the existing CI/CD entrypoints.
- Vitest uses node environment and discovers pure logic tests under `packages/*/src`; tests move with their owning domain during package extraction.
- Docker runtime contains Node, the pnpm-deployed API production dependencies, package metadata and `dist`; Cap uses the optional server-side `CAP_SECRET` and self-hosted widget assets.
- GitHub Actions only builds and pushes the API image on tag pushes, always publishing latest; quality checks are run locally as needed.

## Skills To Use

- `daoyou-backend-api-security`: Nest controllers/guards, auth, admin, cron/internal APIs, LLM/provider security, Redis/SMTP integration boundaries.
- `daoyou-data-layer`: Drizzle schema/migrations, repositories, transactions, Better Auth schema, durable models.
- `daoyou-game-ui-principles`: 所有玩家端玩法 UI 的设计、实现、重构与评审必须先遵守 [.agents/skills/daoyou-game-ui-principles/SKILL.md](.agents/skills/daoyou-game-ui-principles/SKILL.md) 的信息分级、视觉层次和按需披露原则，覆盖常规场景、战斗、地图、创角与弹层。
- `daoyou-game-ui`: `GameViewportLayout` main-flow scene UI structure and review rules.
- `daoyou-story-narrative`：设计、续写、修改或评审本项目的细纲、剧情正文、游戏演出和剧情内教程时，先读[万界道友叙事规范](.agents/skills/daoyou-story-narrative/SKILL.md)。核对关键行动前的可见依据、视角与揭露顺序，以及真实玩法结果的续接。
- `daoyou-item-preview`: 新增道具或调整物品预览字段、文案、层级、交互与适配器时，遵循 [.agents/skills/daoyou-item-preview/SKILL.md](.agents/skills/daoyou-item-preview/SKILL.md) 的固定展示规范和分类基线，避免恢复已删除的冗余信息。
- 宗门主要人物按各宗角色 ID 配专属头像，次要人物按身份复用通用头像，缺合适形象时补入通用库。邪修按身份区分，同一角色跨玩法共用头像。见[宗门与邪修立绘](docs/sect-heretic-portraits.md)。
- 人类立绘以 [修士头像](apps/api/src/prompts/cultivator-avatar.md) 和新版助战头像为准，默认头肩，最多半身。玩家动作插画例外：装备、功法、闭关、悟道与炼体均复用男女各一张盘膝打坐全身像。妖魔保留全身，笔墨与设色对齐新版。新版人物与妖魔立绘均从原稿导出透明 WebP 小图（256×256）和大图（1024×1024，键名加 `-large`），两档均注册。灵兽独立遵循 [灵兽头像](.agents/skills/daoyou-beast-design/references/beast-avatar.md)。
- `daoyou-skill-totems`: 技能图标的水墨图腾构形、机制辨识、固定验收参考与小尺寸防漂移；见 [.agents/skills/daoyou-skill-totems/SKILL.md](.agents/skills/daoyou-skill-totems/SKILL.md)。
- `daoyou-map-art`: 世界总览与独立区域地图的国画水墨、彩墨、地域辨识、空间尺度及素材交付；见 [.agents/skills/daoyou-map-art/SKILL.md](.agents/skills/daoyou-map-art/SKILL.md)。
- `daoyou-scene-art`: 云游探秘按地貌共用的淡墨插画，覆盖题签、案情板和秘境介绍，规范透明底与实际容器中的裁切验收。见 [.agents/skills/daoyou-scene-art/SKILL.md](.agents/skills/daoyou-scene-art/SKILL.md)。
- `daoyou-game-core-domain`: combat-v6 core/rules/projection, sects, equipment, manuals, beasts, and shared inventory/reward rules.
- `daoyou-beast-design`: 灵兽物种、生灵层次、命名、资质成长及出生技能池设计与审查；扩充或调整物种前读取 `.agents/skills/daoyou-beast-design/SKILL.md`，实施同时遵守领域技能。
- 新增、调整或评审灵田灵植与阶段立绘时，使用 [daoyou-spirit-garden-design](.agents/skills/daoyou-spirit-garden-design/SKILL.md)，对照物种和品阶基准、写意彩墨参考及透明图谱验收要求。
- Only the skills present in `.agents/skills/` are project skill entrypoints. For runtime work, inspect `package.json`, `apps/api/src/main.ts`, Vite/Docker configs and `docs/local-development.md`; for condition/alchemy/market work, combine the domain, data and backend skills as applicable.

## Architecture Rules

- New API routes belong to Nest feature modules imported by `apps/api/src/app.module.ts`. Reuse `AccessGuard`/`@Access`, `SessionService`, `JsonBody`, `FirstQuery`, Zod pipes and existing exception filters. Use explicit constructor `@Inject`; the API build deliberately disables implicit design-type metadata.
- Frontend route loaders are UX guards only; backend middleware is the security boundary.
- `/api/auth/*` is Better Auth through `apps/api/src/lib/auth/handler.ts`.
- `/internal/cron/*` uses Bearer `CRON_SECRET` when configured; production requires it, while non-production without `CRON_SECRET` currently allows the request.
- Request/response contracts live in `packages/contracts/src`; domain models live in `packages/game-domain/src`. Use the owning package exports and do not recreate moved definitions.
- At request/identity-to-domain boundaries, explicitly select business fields when constructing numeric deltas, strict runtime objects or event payloads. TypeScript structural typing does not remove extra runtime fields: `attribute_model_version` must not enter point totals, and `ActiveCultivatorRef.status` must not enter strict actor/event objects. Do not sum all values of a request object.
- Resource protocol types and reducers use `@daoyou/contracts/resources`; complete runtime validators are bound in each app's `src/lib/resources/schemas.ts`. Keep the authoritative inventory and sect-delivery checks when changing resource parsing.
- Domain-event transport metadata uses `@daoyou/contracts/events`; the API binds its parser to the game-rules payload validators in `src/lib/mq/domainEventSchema.ts`. Domain event data models live in `game-domain/events`.
- Dev-tool request constructors live in contracts; `apps/api/src/dev-tools/dev-tools-input.ts` binds the current cultivation/root limits and complete reward/mail validators. Keep the local-only access policy in `contracts/dev-tools-access` and enforce it on the server.
- Arena simulation and visibility projection use `game-rules/combat/arena`; `apps/api/src/combat/arena-view.ts` adds the existing API/protocol fields and decorates cached round results. Durable replay models/parsing live in `game-domain/combat/replay-archive`; message delivery envelopes stay in contracts.
- Text, structured output and embedding calls directly use native `@nestjs/ai` `AiService` from `apps/api/src/llm/llm.module.ts`. Nest boundaries inject it explicitly; application functions receive their AI dependency. Player avatar rendering uses the fixed Seedream Images endpoint through the dedicated renderer in `apps/api/src/cultivator/avatar`, as the current native service has no image API. Do not restore `aiClient`, old metrics/routing/types, LLM observation routes, `LLM_PROVIDER`, `LLM_ADVANCED_PROVIDER`, `LLM_DEBUG`, global service locators or a generation compatibility facade.
- Business calls explicitly choose `${provider}.fast` / `${provider}.advanced` and set a stable `label`. Ordinary scenes use `alibaba.fast`; dungeon outline/text/review use `alibaba.advanced`, which requires its model variable. Fast defaults come only from `LLM_PROVIDER_DEFAULT_MODELS` in `packages/contracts/src/llm/config.ts`; advanced registers only when configured, with no automatic fallback or `default` alias. A shared native bulkhead limits 64 concurrent steps; native retry/timeout policies handle attempts. Use `llm/call-options.ts` only for an entire-call deadline via AbortSignal, preserve business schema validation/fallbacks, and abort streams in finally. See `docs/development.md`.
- Native AI usage is collected by the global `onUsage` hook into `wanjiedaoyou_ai_usage_events` and shown separately at `/admin/ai-usage`. New scenes set a stable `label` without wrapping `AiService`; blank labels become `unlabeled`. Count completed model steps, not business requests or failure rates: failed, cancelled and invalid-output calls may consume tokens without emitting usage. Record and query only `server` usage; preserve the legacy `credential_source` column, `byok` constraint and historical data without changing migration `0074`. Omit prompt/output/key data, preserve unpriced costs as `null`, group costs by currency and retain historical pricing snapshots without recalculation.
- Native pricing reads `app_settings.ai_model_pricing_v1` once at startup, matching exact native provider/model IDs through `apps/api/src/llm/model-pricing.ts`. Admins edit it at `/admin/ai-usage`; changes require restarting all API instances. Unmatched models use the operational estimate CNY 1/2 per million input/output tokens; omitted cached-input pricing uses the input rate. Feed native `AiModelDefinition.pricing`, persist its computed `cost` and the same startup pricing snapshot, and mark configured versus default estimates. Do not duplicate the cost formula, mutate live pricing, reuse retired hardcoded quotes or recalculate historical costs. Historical unpriced rows stay `null`; group currencies separately. See `docs/development.md`.
- Model calls use server-configured models and credentials through `LLM_PROVIDER_FACTORIES`, which own provider clients and endpoints rather than model configuration. BYOK is retired: do not restore request model credentials, shared BYOK schemas, `RequestContext.llmConfig` or `x-llm-*` parsing/CORS allowances. Browser startup removes the legacy `daoyou_llm_config` storage item. Keep server API keys/base URLs, provider settings and deployment `VITE_API_BASE_URL` configuration; client input must not choose upstream endpoints or credentials.
- Unattended model calls cost real money. Background LLM jobs (dungeon scenario library, material library) run only when `isBackgroundLlmEnabled()` allows it: on by default in `NODE_ENV=production`, otherwise only with `BACKGROUND_LLM_JOBS=on`. New background LLM work must go through this gate. Agents must not set it to `on`, or run batch generation, unless the user explicitly asks for that run.
- Treat all LLM output as untrusted. Resource, reward, cost, drop, and other state-changing numbers need deterministic service/schema/resource-layer guards.
- Server config: `apps/api/src/config/configuration.module.ts` uses `@nestjs/config`, ignores dotenv discovery, and publishes the validated immutable environment from `lib/config/environment.ts`. Use injected `AppConfigService` in Nest services and that snapshot in framework-independent libraries; do not add direct `process.env` reads outside it.
- Redis access must go through `apps/api/src/lib/redis`; do not instantiate feature-local Redis clients.
- SMTP mail goes through `apps/api/src/lib/admin/smtp.ts`.

## Frontend Rules

- 通用操作、表单控件、同页页签、折叠、滚动区、浮层、分页和主题容器从 `@app/components/design-system/*` 导入。业务通过主题组件使用 Base UI 的组合、受控状态和事件，通知使用 `Toast.useToastManager()`，弹窗归属触发它的组件或玩法。主题原子提供统一外观与状态，场景在调用侧组合布局和业务行为。同一组件新增变体须对应通用语义，场景旧外观通过统一主题调整。组件选用和玩法特例遵循 [主流程场景 UI](.agents/skills/daoyou-game-ui/SKILL.md)。

- 新增或迁移图标渲染统一使用 `apps/web/src/components/ui/GameIcon.tsx`：emoji 直接传值，SVG／WebP／PNG 使用 `icon:名称`；素材统一放在 `apps/web/public/assets/icons/`，名称与路径只在 `components/ui/icons/registry.ts` 注册，业务组件不得自行解析协议或直接引用图标文件。见 `docs/game-icons.md`。

- Numeric data uses Tailwind default `font-mono`; prose inherits the body font. Keep quantity weight/spacing local (`font-semibold tracking-tight`), and do not override `--font-mono` or add numeric font tokens/classes. See `docs/numeric-typography.md`.

- React routes are assembled in `apps/web/src/router.tsx` from `route-definitions/**` and loaded with `lazyRoute`. Preserve route nesting/order and implicit IDs when moving definitions.
- Game scenes use `handle={scene(...)}`; the scene id must exist in `apps/web/src/components/game-shell/gameNavigation.ts`.
- `/game` uses distinct genesis, narrative, viewport, activity, combat, map and dungeon layouts. V6 battles have `CombatV6Layout`; inspect `route-definitions/game.tsx` and its branches for the actual wrapper before changing a scene.
- 所有玩法 UI 必须遵守 `daoyou-game-ui-principles`：突出当前任务和下一步，信息分级分层，未来机制按阶段、辅助资料按需披露；当前比较依据、费用、概率、失败损失与不可逆后果在决策前可见，不得将全部信息等权平铺，也不得以全部折叠代替设计。
- Main-flow game UI must follow `daoyou-game-ui`: identity layer, task layer, and navigation layer stay separate.
- `InkPageShell` and the duplicate path-based `gameShellRegistry` are retired; use the actual route-definition layout nesting.
- Cross-route reusable UI belongs in `apps/web/src/components/feature/**`, `apps/web/src/components/ui/**`, or `apps/web/src/components/game-shell/**`; `apps/web/src/routes/game/**/components` is page-private.
- Reuse `apps/web/src/lib/resources` hooks/store, `fetchJsonCached`, `useTaskList`, and provider contexts before adding new page-level state.

## Data And Domain Rules

- 内容敌人共用生成底座和冻结的 `EnemyPlan`，单人和多人战局调用 `chooseEnemyCommand`。真实玩家构筑与可捕获灵兽使用各自投影。新增遭遇沿用[敌人配置指南](docs/enemy-generation.md)。

- 设计或接入主线章节时遵循 [主线章节与演出的接入](docs/main-story-design.md)。逐幕落实地点、NPC 或设施入口、完成依据及返回落点。复用已有地点，重要通路与真实玩法由对应系统结算，迁移时保留已上线的章幕 ID。
- Do not create parallel `src/db` or `apps/api/src/db`; DB entrypoints are `apps/api/src/lib/drizzle/db.ts` and `schema.ts`.
- The main Drizzle Kit flow manages only `wanjiedaoyou_*` business tables. `drizzle.auth.config.ts` independently manages the fixed `better_auth` schema.
- Nest `DatabaseModule` exposes the same Drizzle client through `DRIZZLE_DATABASE`; never create a second pool. `RuntimeService` closes `DatabaseService` only after draining requests and messaging.
- Pass `DbExecutor` / `DbTransaction` through write paths; do not open a fresh executor inside a transaction.
- Current equipment/items use `inventory_items` and `cultivator_equipment_slots`; personal manuals and beasts belong to the cultivator, while sect combat progression belongs to membership. See `daoyou-data-layer` for tables and ownership.
- Runtime DB access uses `pg.Pool` / node-postgres; use `runDbTasks` when a group of reads may run inside a transaction.
- Active V6 combat is Redis-authoritative; durable history uses `combat_replay_archives` / `combat_replay_participants`, with NATS-backed terminal/replay delivery.
- 常驻战斗状态是不可私自改变的底层约束，见 [战斗常驻状态](docs/battle-vitals.md)。人物与灵兽各自只有一个常驻状态来源，禁止玩法另存或维护跨战资源。助战无常驻战斗状态，每场按当前资格与席位 ID 满状态生成，不锁整轮。换周与改阵只影响下一场，已开战局按单场快照恢复。
- Character persistent state is `cultivators.condition`. Bag consumable facts (including `spec`) are stored in `inventory_items.instance_data`; residual old tables are not the V6 bag authority.
- Character permanent attributes remain vitality, strength, spirit, endurance, speed, willpower. Current projection is `projectCharacterToCombatV6`; display shares that V6 pipeline.
- V6 core must stay independent of rules, projection and content.
- Legacy tables/types can remain without being current authorities. Check runtime callers and `docs/combat-v6-legacy-table-retirement.md` before migration/deletion; `/api/battle-records/*` is removed; do not restore legacy history routes.

## High-Risk Areas

- Client/server build separation, `apps/api/src/main.ts` startup/shutdown, runtime lifecycle and HTTP/WS configuration.
- Auth, Cap, Better Auth schema, admin allowlist, and session cookie passthrough.
- LLM provider headers, prompt schemas, resource/reward/cost parsing, and metrics.
- Drizzle migrations, legacy tables, JSONB model shape, and transaction boundaries.
- `GameViewportLayout`, bottom dock/HUD/world-chat offset, and scene metadata.
- combat-v6 core/content/projection, `condition`, unified inventory, alchemy, market and resource updates.
- Redis CAS/occupancy locks, NATS/outboxes, terminal settlement, cron jobs, rankings and health-check behavior.

## Verification Checklist

- Testing has only two layers: pure `packages/*/src` unit tests and Codex browser/Playwright simulations following `docs/testing.md`. Do not add one-off smoke, E2E, seed, benchmark, or fault-injection scripts.
- Local browser test accounts and their shared password are documented in `docs/testing.md` section 3. Reuse them; query the local database read-only to select existing accounts and characters instead of asking the user for known credentials again. Complete email verification through Mailpit and never apply these credentials or test writes to staging/production.

- Unit tests are forbidden under `apps/web/src` and `apps/api/src`; do not add `*.test.*` or `*.spec.*` files there.
- New unit tests are allowed only for pure, deterministic, reusable engine/domain logic under `packages/*/src`. Integration between pure rules and the engine belongs to the higher-level rules package; bottom-level packages must not depend on higher layers for tests.
- Do not write tests that exercise or mock databases, repositories, HTTP controllers, auth, Redis, LLM/SMTP providers, network APIs, or other third-party services.
- Frontend and backend changes must be verified with lint, typecheck/build, code inspection, and focused manual/runtime checks instead of unit tests.
- For request adapter or mutation changes, verify a valid request with the complete client payload through the real local endpoint; inspect committed values and subsequent resource reads. Include the relevant budget/revision boundary and invalid input. Passing invalid-input checks or testing a manually stripped domain object alone does not verify the adapter. Restore temporary local preparation data following `docs/testing.md`. Migration review evidence and remaining gaps are recorded in `docs/nestjs-monorepo-review.md`.
- For eligible shared engine changes, pick focused tests first, then broader shared-engine checks if the blast radius is large.
- Run `pnpm run lint`, `pnpm run test`, or `pnpm run build` when code/config changes justify it.
- For route/layout changes, run lint/build and inspect the affected navigation and layout behavior manually.
- For LLM/provider changes, run lint/build and inspect provider validation and runtime behavior without adding provider integration tests.
- For data/model changes, inspect generated migrations, transaction boundaries, and build output; do not add database/repository tests.
- For docs/skill-only changes, inspect Markdown structure, skill validation, and `git diff`; full app tests are usually unnecessary.
- Always report commands run and any checks skipped.

## Working Style

- State assumptions before coding. If multiple interpretations exist, surface them.
- Prefer the minimum code that solves the request. Do not add speculative flexibility.
- Touch only files needed for the task. Do not clean unrelated code or revert user changes.
- Match existing patterns even if you would design them differently.
- Remove only unused imports/variables/functions created by your own change.
- For bugs in eligible pure shared engine logic, prefer a reproducing test first. For frontend, backend, database, or third-party behavior, use non-test verification.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
