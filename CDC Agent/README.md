# CDC AI Agent: screens

Chat with the CDC AI Agent, and for the super admin the people who may use it and a log of what they asked. Plain HTML, CSS and JavaScript with no build step.

The server part is `src/agent` in the CDC backend (`/api/agent`).

## Try it on this computer

In the backend folder:

```
node scripts/agent-dev-server.js
```

Then open http://localhost:3001. It uses a throwaway database in memory and a stand-in for Claude, so nothing real is read, sent or spent. The top of that script lists the made-up people to sign in as.

## Put it live

1. Push the backend, then create the first super admin once: `npm run agent:create-super -- --name "Full Name" --mobile 98XXXXXXXX`. It prints a first PIN.
2. Serve this folder as a static site. If the backend has `CORS_ORIGINS` set, add the site's address to it.
3. Add the site to the hub page (`index.html` one folder up).

Optional settings on the backend are listed at the top of `src/agent/config.js`.
