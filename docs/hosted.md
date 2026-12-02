# Use Hosted Jant

[jant.me](https://jant.me) provides managed hosting for Jant. Hosted and self-hosted sites run the same open-source codebase with no feature differences. Servers, databases, media storage, upgrades, and HTTPS certificates are handled by Jant.

## Pricing

One annual plan:

| Item          | Included                       |
| ------------- | ------------------------------ |
| Price         | $10.46 / year                  |
| Blogs         | 3                              |
| Media storage | 10 GB, shared across all blogs |

## Getting started

1. Sign up at [jant.me/signup](https://jant.me/signup).
2. Create a blog in the dashboard and complete payment. The blog goes live at an assigned `*.jant.blog` subdomain.
3. (Optional) Bind a custom domain: open the blog in the dashboard, add your domain under **Custom domain**, create the DNS record shown at your DNS provider, then click **I've added it — verify**. HTTPS certificates are issued and renewed automatically. Each blog supports one custom domain.

## Cancellation, refunds, and deletion

- **Cancel**: go to **Billing → Manage in Stripe**. Your blog stays online until the end of the current billing period, then goes offline with data retained for 90 days. During those 90 days you can renew to bring the blog back online or export its content from the blog page. After 90 days the data is permanently deleted (reminder emails go out 30, 7, and 1 day before deletion).
- **Refund**: within 14 days of your first payment, request a full self-service refund under **Billing → Get a refund** (once per account). The plan ends immediately, the blog goes offline, and data is retained for the same 90 days.
- **Delete**: **Delete blog** on the blog's page removes it permanently right away, with no 90-day retention.

## Migrating

You can move between hosted and self-hosted Jant at any time: run `site export` to export posts, media, and site settings into a standard Hugo directory, then run `site import` into the target site. See [Export and import](export-and-import.md).

The exported directory can also be deployed directly to any Hugo host. To keep a continuous copy in Git, turn on [GitHub Sync](github-sync.md).

## Hosted vs. self-hosted

| Item             | Hosted                           | Self-hosted                                                                    |
| ---------------- | -------------------------------- | ------------------------------------------------------------------------------ |
| Setup            | Sign up and create a blog        | Follow the [Cloudflare](deployment.md) or [Docker](deployment-docker.md) guide |
| Upgrades and ops | Handled by Jant                  | Self-managed                                                                   |
| Data storage     | Database and storage run by Jant | Your own database and storage                                                  |
| Cost             | $10.46 / year                    | Usually $0 on Cloudflare's free tier; server cost with Docker                  |
| Jant Discover    | On by default                    | Off by default                                                                 |

Either way, you can toggle Jant Discover under **Settings → General → Site visibility**.

## Why $10.46

$10.46 is Cloudflare's annual price to register or renew a `.com` domain. It sits in the sweet spot: low enough to renew for years without hesitation, and enough to cover infrastructure so the service stays sustainable.

## Contact

For technical or account questions, email [support@jant.me](mailto:support@jant.me).

## What's next

- [Writing and organizing](writing-and-organizing.md): posts, Threads, and Collections
- [GitHub Sync](github-sync.md): continuous Markdown sync to your GitHub repo
- [Export and import](export-and-import.md): moving between hosted and self-hosted sites
