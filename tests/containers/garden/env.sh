# The settings the proposing tool and the whole-path test read, for this start's accounts. Sourced inside the pod.
at() { node -p "JSON.parse(require('fs').readFileSync('/shared/accounts.json','utf8')).$1"; }
export GARDEN=https://garden-test.internal PDS=https://pds.garden-test.internal PLC_DIRECTORY=https://plc.garden-test.internal HOSTED_KNOT=https://knot.garden-test.internal
export PERSON_HANDLE=alice.test PERSON_PASSWORD="$(cat /shared/password)"
export AGENT_DID="$(at agents)" AGENT_NAME=agents.test AGENT_PASSWORD_FILE=/shared/password AGENT_SSH_KEY=/shared/agents_ssh AGENT_PUSH_PREFIX=git@knot.garden-test.internal:
