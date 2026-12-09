# Platform IDP Web UI Helm Chart

This Helm chart deploys the Platform IDP Web UI application on a Kubernetes cluster.

## Overview

The Platform IDP Web UI is a comprehensive Internal Developer Platform for streamlined application deployment, infrastructure management, and monitoring.

## Chart Components

This Helm chart includes the following Kubernetes resources:

- **Deployment**: Multi-replica deployment with rolling updates, health checks, and security contexts
- **Service**: ClusterIP service exposing port 80 (maps to container port 3000)
- **ConfigMap**: Application configuration and environment variables
- **ServiceAccount**: Dedicated service account for RBAC integration

### What's NOT Included (Simplified Chart)

This is a simplified chart focused on core functionality. The following are NOT included:

- **Ingress**: Use `kubectl port-forward` or configure manually if needed
- **HorizontalPodAutoscaler**: Scale replicas manually using `kubectl scale` or Helm upgrade
- **PodDisruptionBudget**: Manual high availability management
- **NetworkPolicy**: Rely on cluster-level network policies
- **ServiceMonitor**: Use alternative monitoring solutions

## Prerequisites

- Kubernetes 1.19+
- Helm 3.2.0+
- kubectl configured to access your cluster

## Installing the Chart

### Basic Installation

```bash
helm install platform-idp-webui ./helm/platform-idp-webui
```

### Install with Custom Values

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --values ./helm/platform-idp-webui/values-prod.yaml
```

### Install in Specific Namespace

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --namespace platform-idp \
  --create-namespace
```

### Install with Custom Configuration

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --set image.tag=1.0.0
```

## Uninstalling the Chart

```bash
helm uninstall platform-idp-webui --namespace platform-idp
```

## Configuration

The following table lists the configurable parameters and their default values.

### Global Parameters

| Parameter | Description | Default |
|-----------|-------------|---------|
| `replicaCount` | Number of replicas (must be 1 while `ssoBridge.enabled`) | `1` |
| `ssoBridge.enabled` | Developer Intelligence SSO bridge in use; rendering fails with more than one replica | `true` |
| `image.repository` | Image repository | `your-registry/platform-idp-webui` |
| `image.pullPolicy` | Image pull policy | `IfNotPresent` |
| `image.tag` | Image tag | `1.0.0` |
| `nameOverride` | Override chart name | `""` |
| `fullnameOverride` | Override full name | `""` |

### Service Account

| Parameter | Description | Default |
|-----------|-------------|---------|
| `serviceAccount.create` | Create service account | `true` |
| `serviceAccount.annotations` | Service account annotations | `{}` |
| `serviceAccount.name` | Service account name | `""` |

### Security Context

| Parameter | Description | Default |
|-----------|-------------|---------|
| `podSecurityContext.runAsNonRoot` | Run as non-root user | `true` |
| `podSecurityContext.runAsUser` | User ID | `1001` |
| `podSecurityContext.fsGroup` | Group ID | `1001` |
| `securityContext.allowPrivilegeEscalation` | Allow privilege escalation | `false` |
| `securityContext.capabilities.drop` | Drop capabilities | `["ALL"]` |

### Service

| Parameter | Description | Default |
|-----------|-------------|---------|
| `service.type` | Service type | `ClusterIP` |
| `service.port` | Service port | `80` |
| `service.targetPort` | Container port | `3000` |

### Resources

| Parameter | Description | Default |
|-----------|-------------|---------|
| `resources.limits.cpu` | CPU limit | `1000m` |
| `resources.limits.memory` | Memory limit | `1Gi` |
| `resources.requests.cpu` | CPU request | `250m` |
| `resources.requests.memory` | Memory request | `512Mi` |


### Application Configuration

| Parameter | Description | Default |
|-----------|-------------|---------|
| `config.NODE_ENV` | Node environment | `production` |
| `config.PORT` | Application port | `3000` |
| `config.BITBUCKET_BASE_URL` | Bitbucket URL | `https://bitbucket.ngage.netapp.com` |
| `config.JIRA_BASE_URL` | Jira Cloud URL. Every Jira call uses each user's own Atlassian API token from Settings | `https://******.*********.***` |
| `config.JIRA_FIELD_STORY_POINTS`, `JIRA_FIELD_DEV_ASSIGNED`, `JIRA_FIELD_QA_ASSIGNED`, `JIRA_FIELD_TARGET_BUILD` | Jira custom field IDs; empty uses the sandbox IDs | `""` |
| `config.JIRA_MAX_ISSUES` | Most issues one Jira search reads | `1000` |
| `config.ENABLE_AI_CHAT` | Enable AI chat | `true` |
| `config.ENABLE_K8SGPT` | Enable K8sGPT | `true` |
| `config.AZURE_TENANT_ID` | Azure AD directory (tenant) ID | `""` |
| `config.AZURE_CLIENT_ID` | Azure AD application (client) ID | `""` |
| `config.APP_BASE_URL` | Public origin; redirect URI is `${APP_BASE_URL}/api/auth/sso/callback` | `""` |
| `config.PAM_LOGIN_ENABLED` | Username/password login. `"false"` hides the form and refuses `/api/auth/login` | `"true"` |
| `config.SSO_ENABLED` | Explicit SSO kill switch. "Sign in with Microsoft" is shown only when this is `"true"` and `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, and secret `AZURE_CLIENT_SECRET` are all set | `"true"` |

## Environment-Specific Deployments

### Development Environment

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --namespace platform-idp-dev \
  --create-namespace \
  --values ./helm/platform-idp-webui/values-dev.yaml
```

### Production Environment

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --namespace platform-idp-prod \
  --create-namespace \
  --values ./helm/platform-idp-webui/values-prod.yaml
```

## Upgrading the Chart

```bash
helm upgrade platform-idp-webui ./helm/platform-idp-webui \
  --namespace platform-idp \
  --values ./helm/platform-idp-webui/values-prod.yaml
```

## Managing Secrets

### Using Kubernetes Secrets

Create a secret for sensitive data:

```bash
kubectl create secret generic platform-idp-webui-secret \
  --namespace platform-idp \
  --from-literal=ARGOCD_TOKEN='your-token' \
  --from-literal=BITBUCKET_TOKEN='your-token' \
  --from-literal=VASKO_JWT_SECRET='your-secret' \
  --from-literal=AZURE_CLIENT_SECRET='app-registration-secret'
```

`VASKO_JWT_SECRET` must be set to the same value as VASKO's `SECRET_KEY` (the same secret UMS uses as `pam_jwt_secret_key`) — it's how the webui verifies the session JWT VASKO issues at login. No value is templated by this chart; only the key is documented here.

`AZURE_CLIENT_SECRET` is the client secret of the Azure AD App Registration used for "Sign in with Microsoft". It works together with `config.AZURE_TENANT_ID`, `config.AZURE_CLIENT_ID` and `config.APP_BASE_URL`. Set `config.SSO_ENABLED: "false"` to hide Microsoft sign-in without removing those values; SSO stays off unless the three credentials are set, even when `SSO_ENABLED` is `"true"`. Set `config.PAM_LOGIN_ENABLED: "false"` to turn off the username/password login. Setup and rollout: `vasko/vasko-portal/docs/azure-ad-sso.md`.

### Using External Secrets Operator (Recommended)

```yaml
apiVersion: external-secrets.io/v1beta1
kind: ExternalSecret
metadata:
  name: platform-idp-webui-secret
  namespace: platform-idp
spec:
  refreshInterval: 1h
  secretStoreRef:
    name: vault-backend
    kind: SecretStore
  target:
    name: platform-idp-webui-secret
    creationPolicy: Owner
  data:
    - secretKey: ARGOCD_TOKEN
      remoteRef:
        key: platform-idp/argocd
        property: token
    - secretKey: BITBUCKET_TOKEN
      remoteRef:
        key: platform-idp/bitbucket
        property: token
    - secretKey: VASKO_JWT_SECRET
      remoteRef:
        key: platform-idp/vasko
        property: jwt_secret
    - secretKey: AZURE_CLIENT_SECRET
      remoteRef:
        key: platform-idp/vasko
        property: azure_client_secret
```

## Health Checks

The chart includes health checks:

- **Liveness Probe**: `/api/health` (checks if container is alive)
- **Readiness Probe**: `/api/health` (checks if container is ready to serve traffic)

## Accessing the Application

Since this chart doesn't include Ingress by default, use one of these methods:

### Port Forward (Recommended for Testing)

```bash
kubectl port-forward -n platform-idp svc/platform-idp-webui 8080:80
```

Then access at: http://localhost:8080

### LoadBalancer Service (For Production)

Update the service type to LoadBalancer:

```bash
helm upgrade platform-idp-webui ./helm/platform-idp-webui \
  --set service.type=LoadBalancer \
  --namespace platform-idp
```

### NodePort Service

```bash
helm upgrade platform-idp-webui ./helm/platform-idp-webui \
  --set service.type=NodePort \
  --namespace platform-idp
```

### Manual Ingress (If Needed)

Create an ingress resource manually:

```bash
kubectl create ingress platform-idp-webui \
  --class=nginx \
  --rule="platform-idp.example.com/*=platform-idp-webui:80" \
  --namespace platform-idp
```

## Scaling

The Developer Intelligence SSO bridge keeps its single-use codes in process memory, so a code
issued by one pod cannot be redeemed on another. While `ssoBridge.enabled=true` (the default) the
chart refuses `replicaCount > 1`, and the commands below are only for deployments that set
`ssoBridge.enabled=false`. See [docs/sso-bridge-security.md](../../docs/sso-bridge-security.md).

### Manual Scaling

Scale the deployment manually:

```bash
# Scale to 5 replicas
kubectl scale deployment platform-idp-webui --replicas=5 -n platform-idp

# Or using Helm upgrade
helm upgrade platform-idp-webui ./helm/platform-idp-webui \
  --set replicaCount=5 \
  --namespace platform-idp
```

### Auto-scaling (Optional)

If you need auto-scaling, create an HPA manually:

```bash
kubectl autoscale deployment platform-idp-webui \
  --min=2 --max=10 --cpu-percent=80 \
  --namespace platform-idp
```

## Troubleshooting
## Troubleshooting

### Check Pod Status

```bash
kubectl get pods -n platform-idp -l app.kubernetes.io/name=platform-idp-webui
```

### View Pod Logs

```bash
kubectl logs -n platform-idp -l app.kubernetes.io/name=platform-idp-webui --tail=100 -f
```

### Describe Pod

```bash
kubectl describe pod -n platform-idp <pod-name>
```

### Check ConfigMap

```bash
kubectl get configmap -n platform-idp
kubectl describe configmap -n platform-idp platform-idp-webui-config
```

### Check Service

```bash
kubectl get svc -n platform-idp
kubectl describe svc -n platform-idp platform-idp-webui
```

### Port Forward for Local Testing

```bash
kubectl port-forward -n platform-idp svc/platform-idp-webui 8080:80
```

Then access at: http://localhost:8080

## Examples

### Minimal Installation

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --set image.repository=myregistry/platform-idp-webui \
  --set image.tag=latest
```

### Production Installation

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --namespace platform-idp-prod \
  --create-namespace \
  --set image.repository=myregistry/platform-idp-webui \
  --set image.tag=1.0.0
```

### With Custom ConfigMap Values

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --set config.BITBUCKET_BASE_URL=https://bitbucket.company.com \
  --set config.JIRA_BASE_URL=https://jira.company.com 
```

## Validation

### Lint the Chart

```bash
helm lint ./helm/platform-idp-webui
```

### Dry Run Installation

```bash
helm install platform-idp-webui ./helm/platform-idp-webui \
  --namespace platform-idp \
  --dry-run --debug
```

### Template Validation

```bash
helm template platform-idp-webui ./helm/platform-idp-webui \
  --values ./helm/platform-idp-webui/values-prod.yaml
```

## Contributing

When making changes to the chart:

1. Update the `version` in `Chart.yaml`
2. Update this README if adding new parameters
3. Test with `helm lint` and `helm install --dry-run`
4. Test in a dev environment before production

## License

Copyright © 2024 NetApp Platform IDP Team

## Support

For support, please contact: apexeye-idp-platform-team@netapp.com

