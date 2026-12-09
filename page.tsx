"use client"

import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { PageLayout } from '@/components/page-layout'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import { VisuallyHidden } from '@radix-ui/react-visually-hidden'
import {
  Key,
  Trash2,
  RefreshCw,
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  Pencil,
  Clock,
  ShieldCheck,
  Lock,
  Lightbulb,
  GitBranch,
  Ticket,
  Settings,
  Info,
  X,
  ExternalLink,
  Wrench,
  User,
  Sparkles,
  RotateCcw,
  Eye,
  EyeOff,
  Copy,
  Check,
  Plus,
} from 'lucide-react'
import { ArgocdIcon } from '@/components/icons/argocd-icon'
import {
  EMAIL_RE,
  JIRA_ERROR_MESSAGES,
  JIRA_SAVE_ERROR_MESSAGES,
  jiraErrorCodeOf,
  type JiraSaveErrorCode,
} from '@/lib/jira-credentials'
import { fetchJiraConfig } from '@/lib/use-jira-base-url'

const ATLASSIAN_API_TOKENS_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens'

/** A save error that keeps the backend's stable code (doc 6.3). */
class TokenSaveError extends Error {
  constructor(message: string, public readonly code: string | null) {
    super(message)
  }
}

// ─── Types ─────────────────────────────────────────────────────────────────────

type IntegrationType = 'bitbucket' | 'jira' | 'jenkins' | 'blackduck'

interface ArgocdTokenRecord {
  id: string
  integration_type: string
  user_id: string | null
  url: string | null
  description: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  last_used_at: string | null
  token?: string
}

interface TokenRecord {
  id: string
  integration_type: string
  user_id: string | null
  provider: string | null
  environment: string | null
  url: string | null
  description: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  last_used_at: string | null
  /** jira only: Atlassian account email in the stored credential (null for legacy tokens) */
  account_email?: string | null
  /** jira only: last 4 characters of the API token */
  token_preview?: string | null
  /** jira only: 'legacy' = old Data Center token that must be replaced */
  credential_format?: 'cloud' | 'legacy' | null
}

interface ValidationResult {
  is_valid: boolean
  status: 'active' | 'inactive' | 'unknown' | 'needs_update'
  error: string | null
  error_code?: string | null
  validated_at: string
  token_info: Record<string, unknown> | null
  expiry_date: string | null
  permissions: Record<string, boolean> | null
}

// ─── Integration config ─────────────────────────────────────────────────────────

const INTEGRATIONS = [
  {
    value: 'bitbucket' as IntegrationType,
    label: 'Bitbucket',
    icon: GitBranch,
    color: 'text-blue-600',
    bgColor: 'bg-blue-50',
    borderColor: 'border-blue-200',
    activeBg: 'bg-blue-600',
    hoverBorder: 'hover:border-blue-300',
    description: 'Personal access tokens for repository access and CI/CD pipelines',
    defaultUrl: 'https://bitbucket.ngage.netapp.com',
    tokenLabel: 'Personal Access Token',
    urlPlaceholder: 'https://bitbucket.example.com',
    createTokenUrl: (username: string) =>
      `https://bitbucket.ngage.netapp.com/plugins/servlet/access-tokens/users/${username}/manage`,
    // Maps token_info keys returned by the backend to display labels
    tokenInfoLabels: {
      user_name: 'Display Name',
      user_email: 'Email',
      user_slug: 'Username',
      server_display_name: 'Server Name',
      server_url: 'Server URL',
      server_version: 'Version',
    } as Record<string, string>,
    // Maps permission keys to display labels
    permissionLabels: {
      can_list_repos: 'List Repositories',
      can_list_projects: 'List Projects',
    } as Record<string, string>,
  },
  {
    value: 'jira' as IntegrationType,
    label: 'JIRA',
    icon: Ticket,
    color: 'text-orange-600',
    bgColor: 'bg-orange-50',
    borderColor: 'border-orange-200',
    activeBg: 'bg-orange-500',
    hoverBorder: 'hover:border-orange-300',
    description: 'Atlassian API token for Jira Cloud issue tracking and deployment workflow management',
    defaultUrl: 'https://netapp.atlassian.net',
    tokenLabel: 'API token',
    urlPlaceholder: 'https://netapp.atlassian.net',
    createTokenUrl: (_username: string) => ATLASSIAN_API_TOKENS_URL,
    tokenInfoLabels: {
      user_name: 'Display Name',
      user_email: 'Email',
      account_id: 'Account ID',
      active: 'Account Active',
    } as Record<string, string>,
    permissionLabels: {
      can_read_user: 'Read User Info',
      can_list_projects: 'List Projects',
      can_search_issues: 'Search Issues',
    } as Record<string, string>,
  },
  {
    value: 'jenkins' as IntegrationType,
    label: 'Jenkins',
    icon: Wrench,
    color: 'text-red-600',
    bgColor: 'bg-red-50',
    borderColor: 'border-red-200',
    activeBg: 'bg-red-600',
    hoverBorder: 'hover:border-red-300',
    description: 'Username & API token for pipeline deployments and build automation',
    defaultUrl: 'https://cloudinsights-jenkins.daas.netapp.com',
    tokenLabel: 'API Token',
    urlPlaceholder: 'https://cloudinsights-jenkins.daas.netapp.com',
    createTokenUrl: (username: string) =>
      `https://cloudinsights-jenkins.daas.netapp.com/user/${username}/security/`,
    tokenInfoLabels: {
      user_name: 'Display Name',
      jenkins_username: 'Jenkins Username',
      server_url: 'Server URL',
      server_version: 'Version',
    } as Record<string, string>,
    permissionLabels: {
      can_authenticate: 'Authentication',
      can_read_builds: 'Read Builds',
      can_trigger_builds: 'Trigger Builds',
    } as Record<string, string>,
  },
  {
    value: 'blackduck' as IntegrationType,
    label: 'Black Duck',
    icon: ShieldCheck,
    color: 'text-violet-600',
    bgColor: 'bg-violet-50',
    borderColor: 'border-violet-200',
    activeBg: 'bg-violet-600',
    hoverBorder: 'hover:border-violet-300',
    description: 'API token for Black Duck Software Composition Analysis',
    defaultUrl: 'https://blackduck3.eng.netapp.com',
    tokenLabel: 'API Token',
    urlPlaceholder: 'https://blackduck3.eng.netapp.com',
    createTokenUrl: (_username: string) => 'https://blackduck3.eng.netapp.com',
    tokenInfoLabels: {
      user_name: 'Display Name',
      server_url: 'Server URL',
      server_version: 'Version',
    } as Record<string, string>,
    permissionLabels: {} as Record<string, string>,
  },
]

// ─── Status Badge ───────────────────────────────────────────────────────────────

function StatusBadge({
  validating,
  isActive,
  validation,
  needsUpdate = false,
}: {
  validating: boolean
  isActive: boolean
  validation?: ValidationResult
  needsUpdate?: boolean
}) {
  // Text, not just colour (doc 5.2, R010).
  if (needsUpdate || validation?.status === 'needs_update') {
    return (
      <Badge className="bg-amber-100 text-amber-900 border border-amber-300 gap-1 text-xs">
        <AlertCircle className="h-3 w-3" /> Needs update
      </Badge>
    )
  }
  if (validating) {
    return (
      <Badge variant="outline" className="gap-1 text-xs">
        <Loader2 className="h-3 w-3 animate-spin" /> Validating…
      </Badge>
    )
  }
  if (!isActive) {
    return <Badge variant="secondary" className="text-xs">Inactive</Badge>
  }
  if (!validation) {
    return <Badge variant="outline" className="text-xs">Not validated</Badge>
  }
  if (validation.is_valid) {
    return (
      <Badge className="bg-green-100 text-green-800 border border-green-300 gap-1 text-xs">
        <CheckCircle className="h-3 w-3" /> Valid
      </Badge>
    )
  }
  return (
    <Badge variant="destructive" className="gap-1 text-xs">
      <XCircle className="h-3 w-3" /> Invalid
    </Badge>
  )
}

// ─── Validation Panel ───────────────────────────────────────────────────────────

function ValidationPanel({
  validation,
  integration,
}: {
  validation: ValidationResult
  integration: IntegrationType
}) {
  const cfg = INTEGRATIONS.find(i => i.value === integration)!

  return (
    <div className="mt-3 p-4 rounded-lg bg-gray-50 border-2 border-gray-200 text-sm space-y-3">
      <div className="flex items-center gap-2 font-semibold text-gray-700">
        <ShieldCheck className="h-4 w-4 text-blue-600" />
        Validation Result
        <span className="ml-auto text-xs font-normal text-gray-500">
          {new Date(validation.validated_at).toLocaleString()}
        </span>
      </div>

      {validation.error && (
        <p className="text-red-600 text-xs flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {validation.error}
        </p>
      )}

      {validation.token_info && Object.keys(validation.token_info).length > 0 && (
        <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
          {Object.entries(validation.token_info)
            .filter(([, v]) => v !== null && v !== undefined && v !== '')
            .map(([k, v]) => {
              const label = cfg.tokenInfoLabels[k] ?? k.replace(/_/g, ' ')
              return (
                <div key={k} className="flex gap-1">
                  <span className="text-gray-500 shrink-0 capitalize">{label}:</span>
                  <span className="font-medium text-gray-800 truncate">{String(v)}</span>
                </div>
              )
            })}
        </div>
      )}

      {validation.permissions && Object.keys(validation.permissions).length > 0 && (
        <div>
          <p className="text-xs font-medium text-gray-500 mb-1.5">Permissions</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(validation.permissions).map(([perm, ok]) => {
              const label = cfg.permissionLabels[perm] ?? perm.replace(/_/g, ' ')
              return (
                <Badge
                  key={perm}
                  variant="outline"
                  className={`text-xs gap-1 ${ok
                    ? 'border-green-300 bg-green-50 text-green-700'
                    : 'border-red-300 bg-red-50 text-red-700'
                  }`}
                >
                  {ok ? <CheckCircle className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                  {label}
                </Badge>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Integration Token Card ─────────────────────────────────────────────────────

interface IntegrationCardProps {
  integration: typeof INTEGRATIONS[number]
  token: TokenRecord | null
  validation: ValidationResult | undefined
  validating: boolean
  supportsValidation?: boolean
  onConfigure: () => void
  onEdit: (token: TokenRecord) => void
  onValidate: (token: TokenRecord) => void
  onDelete: (id: string) => void
}

function IntegrationCard({
  integration,
  token,
  validation,
  validating,
  supportsValidation = true,
  onConfigure,
  onEdit,
  onValidate,
  onDelete,
}: IntegrationCardProps) {
  const Icon = integration.icon
  const isJira = integration.value === 'jira'
  const needsUpdate = isJira && (token?.credential_format === 'legacy' || validation?.status === 'needs_update')

  return (
    <div className={`border-2 rounded-lg transition-colors ${token ? `${integration.borderColor} bg-white` : 'border-gray-200 bg-gray-50'}`}>
      {/* Header */}
      <div className="flex items-start justify-between p-4">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-lg ${token ? integration.activeBg : 'bg-gray-200'}`}>
            <Icon className={`h-5 w-5 ${token ? 'text-white' : 'text-gray-500'}`} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-900">{integration.label}</span>
              <StatusBadge
                validating={validating}
                isActive={token?.is_active ?? false}
                validation={validation}
                needsUpdate={needsUpdate}
              />
            </div>
            <p className="text-xs text-gray-500 mt-0.5">{integration.description}</p>
          </div>
        </div>

        {token ? (
          <div className="flex items-center gap-1 shrink-0 ml-4">
            {needsUpdate && (
              <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => onEdit(token)}>
                <Key className="h-3.5 w-3.5" /> Replace token
              </Button>
            )}
            {supportsValidation && !needsUpdate && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs border-2"
                onClick={() => onValidate(token)}
                disabled={validating}
              >
                {validating
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  : <RefreshCw className="h-3.5 w-3.5" />}
                {validating ? 'Validating…' : 'Validate'}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-gray-500 hover:text-gray-700"
              title="Edit token"
              onClick={() => onEdit(token)}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-red-400 hover:text-red-600"
              title="Delete token"
              onClick={() => onDelete(token.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <Button size="sm" className="gap-1.5 h-8 shrink-0 ml-4" onClick={onConfigure}>
            <Settings className="h-3.5 w-3.5" /> Configure
          </Button>
        )}
      </div>

      {/* Token metadata (when configured) */}
      {token && (
        <div className="px-4 pb-3 space-y-2 border-t border-gray-100 pt-3 mx-1">
          <div className="flex items-center gap-4 text-xs text-gray-500 flex-wrap">
            {token.provider && (
              <span className="flex items-center gap-1 font-mono bg-gray-100 px-2 py-0.5 rounded text-gray-700">
                <User className="h-3 w-3" /> {token.provider}
              </span>
            )}
            {token.url && (
              <span className="font-mono bg-gray-100 px-2 py-0.5 rounded text-gray-700">{token.url}</span>
            )}
            {isJira && token.account_email && (
              <span className="flex items-center gap-1 text-gray-700">
                <User className="h-3 w-3" /> {token.account_email}
              </span>
            )}
            {isJira && token.token_preview && (
              <span className="font-mono text-gray-700">token …{token.token_preview}</span>
            )}
            {token.description && (
              <span className="text-gray-600">{token.description}</span>
            )}
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" />
              Added {new Date(token.created_at).toLocaleDateString()}
            </span>
            {token.last_used_at && (
              <span>Last used {new Date(token.last_used_at).toLocaleDateString()}</span>
            )}
          </div>

          {needsUpdate && (
            <p className="text-xs flex items-start gap-1 text-amber-800">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              {JIRA_ERROR_MESSAGES.JIRA_TOKEN_LEGACY}
            </p>
          )}

          {!token.url && !isJira && (
            <p className="text-xs flex items-center gap-1 text-amber-600">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Service URL not set — validation requires a URL. Edit to add one.
            </p>
          )}

          {validation && (
            <ValidationPanel validation={validation} integration={token.integration_type as IntegrationType} />
          )}
        </div>
      )}

      {/* Empty state */}
      {!token && (
        <div className="px-4 pb-4 text-center">
          <p className="text-xs text-gray-400 mb-2">No token configured</p>
          <Button
            size="sm"
            variant="outline"
            className={`gap-1.5 border-2 ${integration.borderColor} ${integration.color} ${integration.hoverBorder}`}
            onClick={onConfigure}
          >
            <Settings className="h-3.5 w-3.5" /> Set up {integration.label} token
          </Button>
        </div>
      )}
    </div>
  )
}

// ─── ArgoCD Token Card ──────────────────────────────────────────────────────────

interface ArgocdTokenCardProps {
  token: ArgocdTokenRecord | null
  generating: boolean
  onGenerate: () => void
  onRegenerate: () => void
  onRevoke: () => void
}

function ArgocdTokenCard({ token, generating, onGenerate, onRegenerate, onRevoke }: ArgocdTokenCardProps) {
  const [showToken, setShowToken] = useState(false)
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    if (!token?.token) return
    await navigator.clipboard.writeText(token.token)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className={`border-2 rounded-lg transition-colors ${token ? 'border-teal-200 bg-white' : 'border-gray-200 bg-gray-50'}`}>
      {/* Header */}
      <div className="flex items-start justify-between p-4">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-lg ${token ? 'bg-[#ee794b]' : 'bg-gray-200'}`}>
            <ArgocdIcon className={`h-5 w-5 ${token ? 'text-white' : 'text-gray-500'}`} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-900">ArgoCD Dev</span>
              {generating ? (
                <Badge variant="outline" className="gap-1 text-xs">
                  <Loader2 className="h-3 w-3 animate-spin" /> Working…
                </Badge>
              ) : token ? (
                <Badge className="bg-green-100 text-green-800 border border-green-300 gap-1 text-xs">
                  <CheckCircle className="h-3 w-3" /> Active
                </Badge>
              ) : (
                <Badge variant="outline" className="text-xs">Not generated</Badge>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Read-only ArgoCD token — auto-generated and managed by the platform
            </p>
          </div>
        </div>

        {token ? (
          <div className="flex items-center gap-1 shrink-0 ml-4">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs border-2"
              onClick={onRegenerate}
              disabled={generating}
            >
              {generating
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : <RotateCcw className="h-3.5 w-3.5" />}
              {generating ? 'Regenerating…' : 'Regenerate'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-red-400 hover:text-red-600"
              title="Revoke token"
              onClick={onRevoke}
              disabled={generating}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            className="gap-1.5 h-8 shrink-0 ml-4 bg-teal-600 hover:bg-teal-700"
            onClick={onGenerate}
            disabled={generating}
          >
            {generating
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : <Sparkles className="h-3.5 w-3.5" />}
            {generating ? 'Generating…' : 'Generate'}
          </Button>
        )}
      </div>

      {/* Token metadata */}
      {token && (
        <div className="px-4 pb-3 space-y-2 border-t border-gray-100 pt-3 mx-1">
          <div className="flex items-center gap-4 text-xs text-gray-500 flex-wrap">
            {token.url && (
              <span className="font-mono bg-gray-100 px-2 py-0.5 rounded text-gray-700">{token.url}</span>
            )}
            {token.description && (
              <span className="text-gray-600">{token.description}</span>
            )}
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" />
              Generated {new Date(token.created_at).toLocaleDateString()}
            </span>
            {token.last_used_at && (
              <span>Last used {new Date(token.last_used_at).toLocaleDateString()}</span>
            )}
          </div>

          {/* Token value reveal */}
          {token.token && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <div className="flex-1 flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-md px-3 py-1.5 font-mono text-xs text-gray-800 min-w-0">
                  <span className="truncate flex-1">
                    {showToken ? token.token : '•'.repeat(Math.min(token.token.length, 48))}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-gray-500 hover:text-gray-700 shrink-0"
                  title={showToken ? 'Hide token' : 'Show token'}
                  onClick={() => setShowToken(v => !v)}
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-gray-500 hover:text-teal-600 shrink-0"
                  title="Copy token"
                  onClick={handleCopy}
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs text-teal-700 bg-teal-50 border border-teal-200 rounded px-2 py-1.5">
            <Info className="h-3.5 w-3.5 shrink-0" />
            Token is stored encrypted. Use Regenerate to rotate it — the old token is immediately invalidated.
          </div>
        </div>
      )}

      {/* Empty state */}
      {!token && (
        <div className="px-4 pb-4 text-center">
          <p className="text-xs text-gray-400 mb-2">No token generated yet</p>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 border-2 border-teal-200 text-teal-600 hover:border-teal-300"
            onClick={onGenerate}
            disabled={generating}
          >
            <Sparkles className="h-3.5 w-3.5" /> Generate ArgoCD token
          </Button>
        </div>
      )}
    </div>
  )
}

// ─── Token Form Dialog ──────────────────────────────────────────────────────────

interface TokenFormDialogProps {
  open: boolean
  onClose: () => void
  onSave: (data: { token: string; url: string; description: string; jenkinsUsername?: string; accountEmail?: string }) => Promise<void>
  onTestComplete?: (result: ValidationResult) => void
  integration: IntegrationType
  editing?: TokenRecord | null
  username: string
}

function TokenFormDialog({ open, onClose, onSave, onTestComplete, integration, editing, username }: TokenFormDialogProps) {
  const cfg = INTEGRATIONS.find(i => i.value === integration)!
  const isJenkins = integration === 'jenkins'
  const isJira = integration === 'jira'
  const [accountEmail, setAccountEmail] = useState('')
  const [tokenValue, setTokenValue] = useState('')
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [jenkinsUsername, setJenkinsUsername] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ValidationResult | null>(null)
  const [errors, setErrors] = useState<{ token?: string; url?: string; jenkinsUsername?: string; email?: string; general?: string }>({})
  const emailRef = useRef<HTMLInputElement>(null)
  const tokenRef = useRef<HTMLInputElement>(null)
  const generalErrorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setTokenValue('')
      setUrl(isJira ? cfg.defaultUrl : (editing?.url ?? cfg.defaultUrl))
      setDescription(editing?.description ?? '')
      setJenkinsUsername(editing?.provider ?? (isJenkins ? username : ''))
      setAccountEmail(editing?.account_email ?? '')
      setErrors({})
      setTestResult(null)
    }
  }, [open, editing, cfg.defaultUrl, isJenkins, isJira, username])

  // Jira: the URL is the server's JIRA_BASE_URL (read-only), and the email is
  // pre-filled from the SSO `email` claim unless the saved row has one (doc 4.1).
  useEffect(() => {
    if (!open || !isJira) return
    let alive = true
    fetchJiraConfig().then(c => {
      if (!alive) return
      setUrl(c.baseUrl)
      if (!editing?.account_email && c.ssoEmail) setAccountEmail(prev => prev || c.ssoEmail || '')
    })
    return () => { alive = false }
  }, [open, isJira, editing])

  const jiraMessage = (code: string | null | undefined, fallback: string, detail?: string | null): string => {
    if (code === 'JIRA_EMAIL_MISMATCH') {
      const returned = detail?.match(/\(([^)]+@[^)]+)\)/)?.[1] ?? detail?.match(/[^\s()]+@[^\s()]+/)?.[0]
      return returned
        ? `This token belongs to a different Atlassian account (${returned}).`
        : JIRA_ERROR_MESSAGES.JIRA_EMAIL_MISMATCH
    }
    const c = code as JiraSaveErrorCode | undefined
    return (c && (JIRA_SAVE_ERROR_MESSAGES[c] ?? JIRA_ERROR_MESSAGES[c])) || fallback
  }

  /** Put the error on its field and move focus there; errors not tied to a field go to the message (doc 6.3). */
  const showErrors = (e: typeof errors) => {
    setErrors(e)
    requestAnimationFrame(() => {
      if (e.email) emailRef.current?.focus()
      else if (e.token) tokenRef.current?.focus()
      else if (e.general) generalErrorRef.current?.focus()
    })
  }

  const validate = () => {
    const e: typeof errors = {}
    if (isJira) {
      if (!accountEmail.trim()) e.email = JIRA_ERROR_MESSAGES.JIRA_EMAIL_REQUIRED
      else if (!EMAIL_RE.test(accountEmail.trim())) e.email = JIRA_ERROR_MESSAGES.JIRA_EMAIL_INVALID
      // Editing a Jira token asks for the API token again; the stored value is never shown.
      if (!tokenValue.trim()) e.token = 'Enter your Atlassian API token.'
    } else if (!editing && !tokenValue.trim()) {
      e.token = 'Token value is required'
    }
    if (!url.trim()) e.url = integration === 'blackduck'
      ? 'Server URL is required for Black Duck tokens'
      : 'Service URL is required for token validation'
    if (isJenkins && !jenkinsUsername.trim()) e.jenkinsUsername = 'Jenkins username is required'
    return e
  }

  const handleSave = async () => {
    const e = validate()
    if (Object.keys(e).length > 0) {
      showErrors(e)
      return
    }
    setSaving(true)
    setErrors({})
    try {
      await onSave({
        token: tokenValue.trim(),
        url: url.trim(),
        description: description.trim(),
        ...(isJenkins && { jenkinsUsername: jenkinsUsername.trim() }),
        ...(isJira && { accountEmail: accountEmail.trim() }),
      })
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save token'
      const code = err instanceof TokenSaveError ? err.code : null
      if (isJira && code) {
        const text = jiraMessage(code, msg, msg)
        if (code === 'JIRA_EMAIL_REQUIRED' || code === 'JIRA_EMAIL_INVALID' || code === 'JIRA_EMAIL_MISMATCH') showErrors({ email: text })
        else if (code === 'JIRA_AUTH_REJECTED') showErrors({ token: text })
        else showErrors({ general: text })
      } else if (msg.toLowerCase().includes('already exists') || msg.includes('409')) {
        showErrors({ general: integration === 'blackduck'
          ? 'A token for this server already exists'
          : 'A token for this integration already exists. Use the edit button on the existing token to update it.' })
      } else {
        showErrors({ general: msg })
      }
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    if (!tokenValue.trim() || !url.trim()) return
    if (isJenkins && !jenkinsUsername.trim()) return
    if (isJira) {
      const e = validate()
      if (e.email || e.token) {
        showErrors(e)
        return
      }
    }
    setTesting(true)
    setTestResult(null)
    setErrors({})
    try {
      const res = await fetch(`/api/validate/${integration}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: tokenValue.trim(),
          url: url.trim(),
          ...(isJenkins && { jenkinsUsername: jenkinsUsername.trim() }),
          ...(isJira && { email: accountEmail.trim() }),
        }),
      })
      const result: ValidationResult = await res.json()
      if (isJira && !result.is_valid && result.error_code) {
        result.error = jiraMessage(result.error_code, result.error ?? 'Validation failed', result.error)
      }
      setTestResult(result)
      onTestComplete?.(result)
    } catch {
      const failResult: ValidationResult = {
        is_valid: false,
        status: 'inactive',
        error: 'Could not reach the validation service — check your network connection',
        validated_at: new Date().toISOString(),
        token_info: null,
        expiry_date: null,
        permissions: null,
      }
      setTestResult(failResult)
      onTestComplete?.(failResult)
    } finally {
      setTesting(false)
    }
  }

  const Icon = cfg.icon
  const gradientClass = 'bg-gradient-to-r from-blue-600 to-purple-600'

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md p-0" showCloseButton={false}>
        <VisuallyHidden>
          <DialogTitle>
            {editing ? `Edit ${cfg.label} Token` : `Configure ${cfg.label} Token`}
          </DialogTitle>
        </VisuallyHidden>

        <div className="bg-white rounded-lg w-full overflow-hidden flex flex-col">

          {/* ── Gradient header (JiraManagerDialog style) ── */}
          <div className={`${gradientClass} text-white px-4 py-3 flex items-start justify-between shrink-0`}>
            <div className="flex items-start gap-3 flex-1">
              <div className="shrink-0 w-9 h-9 bg-white/20 rounded-lg flex items-center justify-center">
                <Icon className="h-5 w-5 text-white" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-semibold leading-tight">
                  {editing ? `Edit ${cfg.label} Token` : `Configure ${cfg.label} Token`}
                </h3>
                <p className="text-xs text-white/80 mt-0.5">
                  {editing
                    ? 'Update the token value or metadata'
                    : `Store a ${cfg.label} ${cfg.tokenLabel} securely — encrypted at rest`}
                </p>
                {(!editing || isJira) && username && (
                  <a
                    href={cfg.createTokenUrl(username)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 mt-1 text-xs text-white/90 hover:text-white underline underline-offset-2"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {isJira ? 'Create an Atlassian API token' : `Create a new token in ${cfg.label}`}
                  </a>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-white/20 rounded transition-colors shrink-0"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* ── Form body ── */}
          <div className="p-4 space-y-4">

            {/* Jenkins username — only shown for Jenkins integration */}
            {isJenkins && (
              <div className="bg-gradient-to-br from-gray-50 to-gray-100 border border-gray-200 rounded-lg p-3 space-y-3">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 bg-gray-200 rounded flex items-center justify-center shrink-0">
                    <User className="h-3.5 w-3.5 text-gray-600" />
                  </div>
                  <span className="text-sm font-semibold text-gray-900">
                    Jenkins Username
                    <span className="text-red-500 ml-0.5">*</span>
                  </span>
                </div>
                <Input
                  id="jenkins-username"
                  type="text"
                  placeholder="Your Jenkins username"
                  value={jenkinsUsername}
                  onChange={e => { setJenkinsUsername(e.target.value); setErrors(p => ({ ...p, jenkinsUsername: undefined })) }}
                  autoComplete="username"
                  className={`bg-white h-9 text-sm ${errors.jenkinsUsername ? 'border-red-400' : ''}`}
                />
                {errors.jenkinsUsername && (
                  <p className="text-xs text-red-600 flex items-center gap-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {errors.jenkinsUsername}
                  </p>
                )}
              </div>
            )}

            {/* Atlassian account email — Jira only (doc 6.3) */}
            {isJira && (
              <div className="bg-gradient-to-br from-gray-50 to-gray-100 border border-gray-200 rounded-lg p-3 space-y-2">
                <Label htmlFor="jira-account-email" className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                  <span className="w-6 h-6 bg-gray-200 rounded flex items-center justify-center shrink-0">
                    <User className="h-3.5 w-3.5 text-gray-600" />
                  </span>
                  Atlassian account email
                  <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>
                </Label>
                <Input
                  id="jira-account-email"
                  ref={emailRef}
                  type="email"
                  autoComplete="email"
                  required
                  aria-required="true"
                  aria-invalid={!!errors.email}
                  aria-describedby={`jira-account-email-help${errors.email ? ' jira-account-email-error' : ''}`}
                  placeholder="First.Last@netapp.com"
                  value={accountEmail}
                  onChange={e => { setAccountEmail(e.target.value); setErrors(p => ({ ...p, email: undefined })) }}
                  className={`bg-white h-9 text-sm ${errors.email ? 'border-red-400' : ''}`}
                />
                <p id="jira-account-email-help" className="text-xs text-gray-500">
                  The email on your Atlassian account, usually First.Last@netapp.com.
                </p>
                <div aria-live="polite">
                  {errors.email && (
                    <p id="jira-account-email-error" className="text-xs text-red-600 flex items-center gap-1">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {errors.email}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Token value */}
            <div className="bg-gradient-to-br from-gray-50 to-gray-100 border border-gray-200 rounded-lg p-3 space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 bg-gray-200 rounded flex items-center justify-center shrink-0">
                  <Key className="h-3.5 w-3.5 text-gray-600" />
                </div>
                <label htmlFor="token-value" className="text-sm font-semibold text-gray-900">
                  {cfg.tokenLabel}
                  {(!editing || isJira) && <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>}
                </label>
              </div>
              <Input
                id="token-value"
                ref={tokenRef}
                type="password"
                placeholder={isJira
                  ? (editing ? 'Paste your API token again to update' : 'Paste your Atlassian API token')
                  : editing ? 'Leave empty to keep existing token' : (isJenkins ? 'Your Jenkins API token' : 'Paste your token here')}
                value={tokenValue}
                onChange={e => { setTokenValue(e.target.value); setErrors(p => ({ ...p, token: undefined })) }}
                autoComplete="off"
                aria-invalid={!!errors.token}
                aria-describedby={errors.token ? 'token-value-error' : (isJira ? 'token-value-note' : undefined)}
                className={`bg-white h-9 text-sm ${errors.token ? 'border-red-400' : ''}`}
              />
              {isJira && (
                <p id="token-value-note" className="text-xs text-gray-500 flex items-start gap-1">
                  <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  Atlassian API tokens expire within a year; you will need to create a new one.
                </p>
              )}
              {isJenkins && !editing && (
                <p className="text-xs text-gray-500 flex items-center gap-1">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  Generate an API token at <em>Jenkins → Profile → Security → API Token</em>
                </p>
              )}
              <div aria-live="polite">
                {errors.token && (
                  <p id="token-value-error" className="text-xs text-red-600 flex items-center gap-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {errors.token}
                  </p>
                )}
              </div>
            </div>

            {/* Service URL */}
            <div className="bg-gradient-to-br from-gray-50 to-gray-100 border border-gray-200 rounded-lg p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
                  Service URL
                  <span className="text-red-500">*</span>
                </span>
                <span className="text-xs text-gray-400 flex items-center gap-1">
                  <Info className="h-3 w-3" /> Required for validation
                </span>
              </div>
              <Input
                id="token-url"
                aria-label="Service URL"
                placeholder={cfg.urlPlaceholder}
                value={url}
                readOnly={isJira}
                aria-readonly={isJira}
                onChange={e => { setUrl(e.target.value); setErrors(p => ({ ...p, url: undefined })) }}
                className={`bg-white h-9 text-sm font-mono ${isJira ? 'text-gray-500 cursor-default' : ''} ${errors.url ? 'border-red-400' : ''}`}
              />
              {isJira && (
                <p className="text-xs text-gray-500">Set by the portal for all Jira calls.</p>
              )}
              {errors.url && (
                <p className="text-xs text-red-600 flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {errors.url}
                </p>
              )}
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="token-desc" className="text-sm font-semibold text-gray-700">
                Description <span className="text-gray-400 font-normal">(optional)</span>
              </Label>
              <Input
                id="token-desc"
                placeholder={`e.g. ${cfg.label} integration token for CI/CD`}
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="h-9 text-sm"
              />
            </div>

            {errors.general && (
              <div ref={generalErrorRef} tabIndex={-1} role="alert" className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg p-3 outline-none">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <p className="text-xs text-red-700">{errors.general}</p>
              </div>
            )}

            {/* Inline test result */}
            {testResult && (
              <ValidationPanel validation={testResult} integration={integration} />
            )}
          </div>

          {/* ── Footer ── */}
          <div className="border-t bg-gray-50 px-4 py-3 flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" className="h-8 px-3 text-xs" onClick={onClose} disabled={saving || testing}>
              Cancel
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-3 text-xs gap-1.5"
              onClick={handleTest}
              disabled={!tokenValue.trim() || !url.trim() || (isJenkins && !jenkinsUsername.trim()) || (isJira && !accountEmail.trim()) || saving || testing}
              title={!tokenValue.trim() ? 'Enter a token value to test' : (isJenkins && !jenkinsUsername.trim() ? 'Enter Jenkins username to test' : undefined)}
            >
              {testing
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : <RefreshCw className="h-3.5 w-3.5" />}
              {testing ? 'Testing…' : 'Test Connection'}
            </Button>
            <Button size="sm" className="h-8 px-3 text-xs font-semibold ml-auto" onClick={handleSave} disabled={saving || testing} aria-busy={saving}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
              {editing ? 'Update Token' : 'Save Token'}
            </Button>
          </div>

        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const { user, refreshTokens } = useAuth()
  const username = user?.username ?? ''

  // Keyed by integration_type — one system-wide token per integration
  const [tokenMap, setTokenMap] = useState<Record<IntegrationType, TokenRecord | null>>({
    bitbucket: null,
    jira: null,
    jenkins: null,
    blackduck: null,
  })
  // All BD tokens (one per server) — blackduck supports multiple
  const [bdTokens, setBdTokens] = useState<TokenRecord[]>([])
  const [argocdToken, setArgocdToken] = useState<ArgocdTokenRecord | null>(null)
  const [argocdGenerating, setArgocdGenerating] = useState(false)
  const [validationMap, setValidationMap] = useState<Record<string, ValidationResult>>({})
  const [validatingMap, setValidatingMap] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [dialogIntegration, setDialogIntegration] = useState<IntegrationType>('bitbucket')
  const [editingToken, setEditingToken] = useState<TokenRecord | null>(null)

  const fetchTokens = useCallback(async () => {
    if (!username) return
    setLoading(true)
    try {
      const uid = encodeURIComponent(username)
      const [bbRes, jiraRes, jenkinsRes, bdRes, argocdRes] = await Promise.all([
        fetch(`/api/settings/tokens?integration_type=bitbucket&is_active=true&user_id=${uid}`),
        fetch(`/api/settings/tokens?integration_type=jira&is_active=true&user_id=${uid}`),
        fetch(`/api/settings/tokens?integration_type=jenkins&is_active=true&user_id=${uid}`),
        fetch(`/api/settings/tokens?integration_type=blackduck&is_active=true&user_id=${uid}`),
        fetch(`/api/settings/tokens/argocd-dev?user_id=${uid}`),
      ])
      const bbData = bbRes.ok ? await bbRes.json() : { tokens: [] }
      const jiraData = jiraRes.ok ? await jiraRes.json() : { tokens: [] }
      const jenkinsData = jenkinsRes.ok ? await jenkinsRes.json() : { tokens: [] }
      const bdData = bdRes.ok ? await bdRes.json() : { tokens: [] }

      // Pick the most recently updated token for each integration (unique constraint
      // means there should be at most one system-wide token, but guard anyway)
      const pick = (list: TokenRecord[]): TokenRecord | null => {
        if (!list.length) return null
        return list.slice().sort(
          (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        )[0]
      }

      const allBdTokens: TokenRecord[] = bdData.tokens ?? []
      setBdTokens(allBdTokens)
      setTokenMap({
        bitbucket: pick(bbData.tokens ?? []),
        jira: pick(jiraData.tokens ?? []),
        jenkins: pick(jenkinsData.tokens ?? []),
        blackduck: pick(allBdTokens),  // first one for sidebar configured count
      })
      // 404 means not yet generated — treat as null
      setArgocdToken(argocdRes.ok ? await argocdRes.json() : null)
    } catch {
      setTokenMap({ bitbucket: null, jira: null, jenkins: null, blackduck: null })
      setArgocdToken(null)
    } finally {
      setLoading(false)
    }
  }, [username])

  useEffect(() => { fetchTokens() }, [fetchTokens])

  const validateToken = useCallback(async (token: TokenRecord) => {
    if (!token.url) return
    setValidatingMap(p => ({ ...p, [token.id]: true }))
    try {
      const res = await fetch(`/api/settings/tokens/${token.id}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: username }),
      })
      if (res.ok) {
        const result: ValidationResult = await res.json()
        setValidationMap(p => ({ ...p, [token.id]: result }))
      }
    } catch {
      // best-effort — silent on network error
    } finally {
      setValidatingMap(p => ({ ...p, [token.id]: false }))
    }
  }, [username])

  // Auto-validate configured tokens whenever the token map changes (page load + after save/delete).
  // BD tokens are validated from bdTokens (the full list) not tokenMap.blackduck (which is only one).
  useEffect(() => {
    const nonBd = (['bitbucket', 'jira', 'jenkins'] as IntegrationType[])
      .map(t => tokenMap[t])
      .filter((t): t is TokenRecord => t !== null)
    ;[...nonBd, ...bdTokens].forEach(token => void validateToken(token))
  }, [tokenMap, bdTokens, validateToken])

  const openConfigureDialog = (integration: IntegrationType) => {
    setDialogIntegration(integration)
    setEditingToken(null)
    setDialogOpen(true)
  }

  const openEditDialog = (integration: IntegrationType, token: TokenRecord) => {
    setDialogIntegration(integration)
    setEditingToken(token)
    setDialogOpen(true)
  }

  const handleSave = async (data: { token: string; url: string; description: string; jenkinsUsername?: string; accountEmail?: string }) => {
    if (editingToken) {
      const payload: Record<string, unknown> = {
        url: data.url || null,
        description: data.description || null,
      }
      if (data.token) payload.token = data.token
      if (data.jenkinsUsername) payload.provider = data.jenkinsUsername
      if (data.accountEmail) payload.account_email = data.accountEmail

      const res = await fetch(`/api/settings/tokens/${editingToken.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new TokenSaveError(err.error ?? `HTTP ${res.status}`, jiraErrorCodeOf(err))
      }
    } else {
      const res = await fetch('/api/settings/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          integration_type: dialogIntegration,
          token: data.token,
          user_id: username,
          url: data.url || null,
          description: data.description || null,
          ...(data.jenkinsUsername && { provider: data.jenkinsUsername }),
          ...(data.accountEmail && { account_email: data.accountEmail }),
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        const msg = err.error ?? `HTTP ${res.status}`
        // Surface conflict as friendly duplicate message
        if (res.status === 409) throw new Error(err.error ?? 'A token for this server already exists')
        throw new TokenSaveError(msg, jiraErrorCodeOf(err))
      }
    }
    await fetchTokens()
    await refreshTokens()
  }

  const handleValidate = (token: TokenRecord) => {
    void validateToken(token)
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this token? This cannot be undone.')) return
    await fetch(`/api/settings/tokens/${id}`, { method: 'DELETE' })
    setValidationMap(p => { const n = { ...p }; delete n[id]; return n })
    await fetchTokens()
    await refreshTokens()
  }

  const handleGenerateArgocdToken = async () => {
    setArgocdGenerating(true)
    try {
      const res = await fetch(`/api/settings/tokens/argocd-dev?user_id=${encodeURIComponent(username)}`, { method: 'POST' })
      if (res.ok) setArgocdToken(await res.json())
    } finally {
      setArgocdGenerating(false)
    }
  }

  const handleRevokeArgocdToken = async () => {
    if (!confirm('Revoke this ArgoCD token? Any service using it will lose access immediately.')) return
    setArgocdGenerating(true)
    try {
      const res = await fetch(`/api/settings/tokens/argocd-dev?user_id=${encodeURIComponent(username)}`, { method: 'DELETE' })
      if (res.ok) setArgocdToken(null)
    } finally {
      setArgocdGenerating(false)
    }
  }

  const configuredCount = Object.values(tokenMap).filter(Boolean).length + (argocdToken ? 1 : 0)

  return (
    <PageLayout
      title="Settings"
      description="Manage API tokens and authentication for integrated services"
    >
      <div className="max-w-7xl mx-auto p-4 lg:p-6">
        <div className="grid lg:grid-cols-5 gap-6">

          {/* ── Main Panel ── */}
          <div className="lg:col-span-3">
            <Card className="shadow-lg border-2">
              <CardHeader className="bg-linear-to-r from-blue-50 to-indigo-50 border-b">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-600 rounded-lg">
                    <Key className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <CardTitle className="text-2xl">Token Management</CardTitle>
                    <CardDescription className="text-base">
                      Configure API tokens for integrated services
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-6 space-y-4">
                {loading ? (
                  <div className="flex items-center justify-center py-16 text-gray-400 gap-2">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span className="text-sm">Loading tokens…</span>
                  </div>
                ) : (
                  <>
                    {(!tokenMap.jira || tokenMap.jira.credential_format === 'legacy'
                      || (tokenMap.jira && validationMap[tokenMap.jira.id]?.status === 'needs_update')) && (
                      <div
                        role="region"
                        aria-label="Jira token update needed"
                        className="flex items-start gap-3 rounded-lg border-2 border-amber-300 bg-amber-50 p-4"
                      >
                        <AlertCircle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                        <div className="flex-1 text-sm text-amber-900">
                          <p className="font-semibold">Jira moved to Jira Cloud. Create an Atlassian API token and save it below.</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <a
                              href={ATLASSIAN_API_TOKENS_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-amber-900 underline underline-offset-2 hover:text-amber-700"
                            >
                              <ExternalLink className="h-3.5 w-3.5" /> Create an Atlassian API token
                            </a>
                            <Button
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => tokenMap.jira ? openEditDialog('jira', tokenMap.jira) : openConfigureDialog('jira')}
                            >
                              {tokenMap.jira ? 'Replace Jira token' : 'Set up Jira token'}
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    <p className="text-sm text-gray-500">
                      Each integration uses one system-wide token. Tokens are encrypted at rest and
                      validated directly against the service.
                    </p>

                    <div className="space-y-4">
                      {INTEGRATIONS.filter(intg => intg.value !== 'blackduck').map(intg => {
                        const token = tokenMap[intg.value]
                        const validation = token ? validationMap[token.id] : undefined
                        return (
                          <IntegrationCard
                            key={intg.value}
                            integration={intg}
                            token={token}
                            validation={validation}
                            validating={validatingMap[token?.id ?? ''] ?? false}
                            supportsValidation={true}
                            onConfigure={() => openConfigureDialog(intg.value)}
                            onEdit={(t) => openEditDialog(intg.value, t)}
                            onValidate={handleValidate}
                            onDelete={handleDelete}
                          />
                        )
                      })}

                      {/* Black Duck — one card per server, supports multiple tokens */}
                      {(() => {
                        const bdIntegration = INTEGRATIONS.find(i => i.value === 'blackduck')!
                        if (bdTokens.length === 0) {
                          return (
                            <IntegrationCard
                              integration={bdIntegration}
                              token={null}
                              validation={undefined}
                              validating={false}
                              onConfigure={() => openConfigureDialog('blackduck')}
                              onEdit={() => {}}
                              onValidate={() => {}}
                              onDelete={() => {}}
                            />
                          )
                        }
                        return (
                          <div className="space-y-2">
                            {bdTokens.map(t => (
                              <IntegrationCard
                                key={t.id}
                                integration={bdIntegration}
                                token={t}
                                validation={validationMap[t.id]}
                                validating={validatingMap[t.id] ?? false}
                                onConfigure={() => {}}
                                onEdit={(tok) => openEditDialog('blackduck', tok)}
                                onValidate={handleValidate}
                                onDelete={handleDelete}
                              />
                            ))}
                            <Button
                              size="sm"
                              variant="outline"
                              className="w-full gap-1.5 border-dashed"
                              onClick={() => openConfigureDialog('blackduck')}
                            >
                              <Plus className="h-3.5 w-3.5" /> Add another Black Duck server
                            </Button>
                          </div>
                        )
                      })()}
                      <ArgocdTokenCard
                        token={argocdToken}
                        generating={argocdGenerating}
                        onGenerate={handleGenerateArgocdToken}
                        onRegenerate={handleGenerateArgocdToken}
                        onRevoke={handleRevokeArgocdToken}
                      />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ── Sidebar ── */}
          <div className="lg:col-span-2 space-y-6">

            {/* Security info */}
            <Card className="border-2 border-blue-200 bg-linear-to-br from-blue-50 to-blue-100">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Lock className="h-5 w-5 text-blue-600" />
                  Secure by Design
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-start gap-2">
                  <CheckCircle className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                  <span>Tokens are encrypted with <strong>Fernet (AES-128)</strong> before storage</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                  <span>Plain-text values are <strong>never returned</strong> after creation</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                  <span>Validate anytime to confirm a token is still active</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                  <span>Deletion is a soft delete — contact admin to restore</span>
                </div>
              </CardContent>
            </Card>

            {/* Integration status */}
            <Card className="border-2">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">Integration Status</CardTitle>
                <CardDescription>
                  {configuredCount} of {INTEGRATIONS.length + 1} integrations configured
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {INTEGRATIONS.map(intg => {
                  const token = tokenMap[intg.value]
                  const Icon = intg.icon
                  return (
                    <div key={intg.value} className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <Icon className={`h-4 w-4 ${intg.color}`} />
                        <span className="font-medium">{intg.label}</span>
                      </div>
                      {token ? (
                        <Badge className="bg-green-100 text-green-800 border border-green-300 gap-1 text-xs">
                          <CheckCircle className="h-3 w-3" /> Configured
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-xs text-gray-400">
                          Not configured
                        </Badge>
                      )}
                    </div>
                  )
                })}
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <ArgocdIcon className="h-4 w-4 text-[#ee794b]" />
                    <span className="font-medium">ArgoCD Dev</span>
                  </div>
                  {argocdToken ? (
                    <Badge className="bg-green-100 text-green-800 border border-green-300 gap-1 text-xs">
                      <CheckCircle className="h-3 w-3" /> Configured
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-xs text-gray-400">
                      Not configured
                    </Badge>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Tips */}
            <Card className="border-2 border-yellow-200 bg-yellow-50">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Lightbulb className="h-5 w-5 text-yellow-600" />
                  Tips
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-gray-700">
                <p>
                  🔑 <strong>Bitbucket:</strong> Generate a Personal Access Token at{' '}
                  {username ? (
                    <a
                      href={INTEGRATIONS.find(i => i.value === 'bitbucket')!.createTokenUrl(username)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 underline underline-offset-2 hover:text-blue-800"
                    >
                      Bitbucket → Profile → Access Tokens
                    </a>
                  ) : (
                    <em>Bitbucket → Profile → Access Tokens</em>
                  )}
                </p>
                <p>
                  🎫 <strong>JIRA:</strong> Create an Atlassian API token at{' '}
                  <a
                    href={ATLASSIAN_API_TOKENS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 underline underline-offset-2 hover:text-blue-800 break-all"
                  >
                    Atlassian account → Security → API tokens
                  </a>
                  , and save it with the email on your Atlassian account (usually First.Last@netapp.com).
                </p>
                <p>
                  🔧 <strong>Jenkins:</strong> Generate an API token at{' '}
                  {username ? (
                    <a
                      href={INTEGRATIONS.find(i => i.value === 'jenkins')!.createTokenUrl(username)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 underline underline-offset-2 hover:text-blue-800"
                    >
                      Jenkins → Profile → Security → API Token
                    </a>
                  ) : (
                    <em>Jenkins → Profile → Security → API Token</em>
                  )}
                </p>
                <p>
                  🛡️ <strong>Black Duck:</strong> Generate an API token at{' '}
                  <em>Black Duck → User Menu → My Access Tokens</em>. Use the BD Server URL as the service URL.
                </p>
                <p>
                  ✨ <strong>ArgoCD Dev:</strong> This token is auto-generated by the platform — no manual token needed. Click Generate to create one; use Regenerate to rotate it (the old token is immediately invalidated).
                </p>
                <p>
                  ✅ <strong>Validate:</strong> Click Validate after saving to confirm the token is active and has the correct permissions
                </p>
                <p>
                  🔗 <strong>URL:</strong> The service URL is required for token validation to succeed
                </p>
              </CardContent>
            </Card>

          </div>
        </div>
      </div>

      <TokenFormDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSave={handleSave}
        onTestComplete={(result) => {
          if (editingToken) setValidationMap(p => ({ ...p, [editingToken.id]: result }))
        }}
        integration={dialogIntegration}
        editing={editingToken}
        username={username}
      />
    </PageLayout>
  )
}
