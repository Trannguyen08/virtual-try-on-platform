# Browser UI and authorization baseline

- PASS unauthenticated admin API denied (401)
- PASS customer password login
- PASS customer admin API denied (403)
- PASS admin login and admin overview UI
- PASS admin analytics API (200)

Isolated PostgreSQL/Redis; synthetic accounts; mock Garment3D. Google and external services not exercised.
