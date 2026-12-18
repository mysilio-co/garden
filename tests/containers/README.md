# Garden's test servers

Garden and everything it talks to, running in Podman on your own computer: Tangled's own servers, an account server and two test accounts. Nothing you do here is public, and it all goes when you stop it.

## Install first

| needed | check with |
|---|---|
| Podman 5 or later ([install](https://podman.io/docs/installation)) | `podman --version` |
| Chrome, Chromium or Edge, to look at Garden yourself | |
| 10 GB of free disk, 8 GB of memory | |

On a Mac, also run `podman machine init --memory 8192 --disk-size 60` and `podman machine start` once.

## Commands

Type these from this folder, `tests/containers`.

| command | what it does |
|---|---|
| `./run start` | builds what has changed, starts everything, and says when it's ready |
| `./run check` | asks each server whether it's working |
| `./run open` | opens a browser window on Garden |
| `./run propose example "Example page"` | proposes the files in the folder `example` as the agent |
| `./run test` | runs the automated test of the whole path |
| `./run logs knot` | shows one server's log; the servers are listed below |
| `./run stop` | stops everything and deletes the accounts and websites made here |
| `./run remove` | also deletes the images it built and the ones it downloaded |

The first start took 34 minutes with two processor cores on an AMD Ryzen 5 7640HS, slowed at times to keep it cool. Later starts take about 10 seconds. It all uses about 7 GB of disk.

## Walk the path by hand

1. `./run start`, then `./run open`. The window is the only browser that can reach the test Garden, at https://garden-test.alt.
2. Sign in as `alice.test`. `./run start` prints the password, which is new each time.
3. Open the garden Personal, then Settings. Type a name such as `mysite.test` under Domain and press New repository. The first time, Garden sends you to the account server for permission; then press New repository again, and Create. Wait until the New repository form closes.
4. Still in Settings, type `agents.test` under Agent id and press Add.
5. Open Website and write `Hello from the test garden` in its chat. Garden only approves a page whose words a person wrote there.
6. In a terminal, type `./run propose example "Example page"`.
7. The page appears under Website within 15 seconds. Press Approve, and it says Approved.

To propose another change, edit the files in `example`, or use a folder of your own, and write the new words in the chat first.

## The servers

| name | what it is |
|---|---|
| `proxy` | gives each server an https address ending in `garden-test.alt` |
| `accounts` | the account server, its identity directory, and the accounts alice.test and agents.test |
| `knot` | Tangled's server for repositories and proposals |
| `relay` | Tangled's relay, which tells the others what changed on the knot |
| `mirror` | Tangled's merge server, which does the merge when you press Approve |
| `api` | Tangled's API, which Approve calls |
| `database` | Postgres, used by `mirror` |
| `garden` | this copy of Garden, with a browser for the test |

`stack.yaml` sets them all up. Tangled's code is pinned to one commit in `servers/Containerfile`, and the other images to a digest.

There is no spindle, Tangled's server for running tasks, because Approve doesn't use one. On a network with no way out it could only pretend to run a task, or run it in a virtual machine, which needs Linux with KVM.

## Network

The servers run on a Podman network with no way out, and listen only on 127.0.0.1, port 8443. Building downloads from docker.io, deb.debian.org, registry.npmjs.org, github.com, crates.io and tangled.org. Certificates, keys and the password are made new at each start and are never saved here.

## If something goes wrong

- **The port is in use.** `GARDEN_TEST_PORT=8444 ./run start`
- **The computer gets hot or slow while building.** `GARDEN_TEST_CORES=2 ./run start` builds with two processor cores instead of four.
- **The build fails.** The whole log is in `build.log`. Type `./run start` again, and it goes on from the last finished step.
- **A server isn't ready.** `./run check` names it, and `./run logs <name>` shows why.
- **`kill network process: permission denied` on Ubuntu.** It does no harm; everything is stopped.
- **No browser is found.** `BROWSER_PATH=/path/to/chrome ./run open`
