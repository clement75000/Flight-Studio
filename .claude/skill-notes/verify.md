# Verify notes

`pnpm build && pnpm e2e` runs the built app on port 4491 with stand-ins, from first start to publish kit, and checks
overflow and target sizes at five sizes. Screenshots land in `test-results/shots/`: look at them. Never use port 4480, it is the user's.
