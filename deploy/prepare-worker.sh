# nexxo-fp: 1813c8b1
# Run with bash from the restricted, server-owned deployment script before the API rollout.
set -euo pipefail
image=${1:?Expected the API image}
[[ "$image" =~ ^ghcr\.io/duydlam/nexxo-payment-links-api:sha-[0-9a-f]{40}$ ]] || exit 64
manifest="$(dirname "${BASH_SOURCE[0]}")/worker.yaml"
cluster() { k3s kubectl --namespace prod "$@"; }
# Run the same forward-only migration as startup. The database lock also
# serializes retries after a deploy interruption.
job="nexxo-migrate-${image: -12}-$(date +%s)"
cluster create -f - <<YAML
apiVersion: batch/v1
kind: Job
metadata:
  name: $job
spec:
  backoffLimit: 1
  ttlSecondsAfterFinished: 600
  activeDeadlineSeconds: 180
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      imagePullSecrets: [{name: ghcr-pull}]
      containers:
        - name: migrate
          image: $image
          command: [node, apps/api/dist/main.js, migrate]
          envFrom:
            - secretRef: {name: nexxo-payment-links-runtime}
            - secretRef: {name: nexxo-payment-links-redis}
YAML
cluster wait --for=condition=complete "job/$job" --timeout=200s
sed "s|API_IMAGE_PLACEHOLDER|$image|" "$manifest" | cluster apply -f -
cluster rollout status deployment/nexxo-payment-links-worker --timeout=180s
