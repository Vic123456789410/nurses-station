import { createClient } from 'npm:@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const deviceTokensValue = Deno.env.get('DEVICE_TOKENS')

if (!supabaseUrl || !serviceRoleKey || !deviceTokensValue) {
  throw new Error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and DEVICE_TOKENS must be configured')
}

const deviceTokens: Record<string, string> = JSON.parse(deviceTokensValue)
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false }
})

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-device-id, x-device-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}

function respond(body: Record<string, string>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const deviceId = request.headers.get('x-device-id')?.trim()
  const token = request.headers.get('x-device-token')
  if (!deviceId || !token || !deviceTokens[deviceId] || token !== deviceTokens[deviceId]) {
    return respond({ error: 'Invalid device credentials' }, 401)
  }

  let payload: Record<string, unknown>
  try {
    const body: unknown = await request.json()
    if (!isRecord(body)) return respond({ error: 'Request body must be a JSON object' }, 400)
    payload = body
  } catch {
    return respond({ error: 'Request body must be valid JSON' }, 400)
  }

  const movementScore = payload.movement_score
  const voltagePeak = payload.voltage_peak
  const eventType = payload.event_type
  if (
    typeof movementScore !== 'number' ||
    !Number.isFinite(movementScore) ||
    movementScore < 0 ||
    movementScore > 100
  ) {
    return respond({ error: 'movement_score must be a number from 0 to 100' }, 400)
  }
  if (
    typeof voltagePeak !== 'number' ||
    !Number.isFinite(voltagePeak) ||
    voltagePeak < 0
  ) {
    return respond({ error: 'voltage_peak must be a non-negative number' }, 400)
  }
  if (eventType !== null && eventType !== 'minor' && eventType !== 'major') {
    return respond({ error: 'event_type must be null, minor, or major' }, 400)
  }

  const { data: device, error: deviceError } = await supabase
    .from('devices')
    .select('id, patient_id, organization_id, monitoring_enabled')
    .eq('device_id', deviceId)
    .maybeSingle()

  if (deviceError) {
    console.error('Device lookup failed:', deviceError.message)
    return respond({ error: 'Could not verify device registration' }, 500)
  }
  if (!device) {
    return respond({ error: 'Device is not registered' }, 404)
  }

  const recordedAt = new Date().toISOString()
  const { error: heartbeatError } = await supabase
    .from('devices')
    .update({ last_seen_at: recordedAt })
    .eq('id', device.id)

  if (heartbeatError) {
    console.error('Device heartbeat update failed:', heartbeatError.message)
    return respond({ error: 'Could not update device connection status' }, 500)
  }

  if (device.patient_id == null || !device.organization_id) {
    return respond({ error: 'Device has no assigned patient' }, 404)
  }
  if (!device.monitoring_enabled) {
    return respond({ error: 'Monitoring is paused for this device' }, 409)
  }

  const { error: insertError } = await supabase.from('readings').insert({
    device_id: deviceId,
    organization_id: device.organization_id,
    patient_id: device.patient_id,
    movement_score: movementScore,
    voltage_peak: voltagePeak,
    event_type: eventType,
    recorded_at: recordedAt
  })

  if (insertError) {
    console.error('Reading insert failed:', insertError.message)
    return respond({ error: 'Could not save reading' }, 500)
  }

  return respond({ status: 'saved' }, 201)
})
