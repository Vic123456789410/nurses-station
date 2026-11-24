# ESP32 piezoelectric pad

This sketch samples a conditioned piezoelectric pad on ESP32 GPIO 32, shows status on a 20×4 I2C LCD, and sends a reading every 5 seconds through the `ingest-reading` Supabase Edge Function.

The function writes the fields the dashboard uses: `device_id`, `patient_id`, `organization_id`, `movement_score`, `voltage_peak`, `event_type`, and `recorded_at`. It looks up the patient and organization from the registered device, so the ESP32 does not send or choose those IDs.

The database stores each reading with its registered device. A score below the device's `movement_threshold_score` (default 10, matching the sketch's minor-movement cutoff) counts as no meaningful movement. While monitoring is enabled, new readings that show inactivity generate one alert at each configured device threshold: `immobility_threshold_minutes` (info), `urgent_threshold_minutes`, and `emergency_threshold_minutes`. These are voltage-derived movement alerts, not alerts from a direct 0–3.3 V mapping; 0–3.3 V is the ESP32 input safety range. Alerts are evaluated when a reading arrives, so they cannot be generated if the device stops sending readings entirely.

The website shows a device as connected when the Edge Function has received an authenticated request from it in the last 30 seconds. Apply the schema migration and redeploy `ingest-reading` for this heartbeat status to work; it is tracked even when monitoring is paused.

## Direct `pressure_readings` firmware

The alternate `ESPSupabase` sketch can insert directly into `public.pressure_readings` with `device_id`, `movement_score`, `voltage_peak`, and `event_type` (`none`, `minor`, or `major`). Apply [`20261121225700_pressure_readings_esp32_compat.sql`](../../supabase/migrations/20261121225700_pressure_readings_esp32_compat.sql) after the main schema. A database trigger supplies the device's organization and patient, updates its heartbeat, and mirrors each row into `readings` so existing dashboard charts and alerts continue to work. The authenticated ESP account must belong to the same organization as its registered device.

Do not embed a personal account password in device firmware. Use a dedicated account with access only to the device's organization, and rotate any Wi-Fi or account credentials that have been shared in plain text.

## Hardware safety and calibration

- The sketch expects a **conditioned analog signal** that stays between 0 V and 3.3 V. Do not connect a bare piezo disc directly to GPIO 32: piezo pulses can exceed the ESP32 ADC limits or go below ground. Use a suitable piezo interface/protection circuit and verify its output with a meter before connecting the ESP32.
- Connect the conditioned analog output to GPIO 32 and its ground to ESP32 ground.
- Connect the LCD's SDA to GPIO 21 and SCL to GPIO 22; the default I2C address is `0x27`. Change `LCD_ADDRESS` in the sketch if your LCD backpack uses another address.
- Install an Arduino-compatible `LiquidCrystal_I2C` library in Arduino IDE before compiling.
- The initial score scale and minor/major cutoffs are example calibration values. Adjust `NOISE_FLOOR_MV`, `FULL_SCALE_MOVEMENT_MV`, `MINOR_MOVEMENT_SCORE`, and `MAJOR_MOVEMENT_SCORE` in the sketch after testing your pad.
- `event_type` records the detected movement category in `readings`; it does not prove that a nurse repositioned the patient. The sketch does not create `repositioning_events`.

## Supabase setup

1. In the app, register a device using the `DEVICE_ID` value and assign it to the correct patient. Enable monitoring.
2. Deploy the Edge Function from the repository root:

   ```sh
   supabase functions deploy ingest-reading --no-verify-jwt
   ```

   The function verifies its own per-device token, so the platform JWT check is disabled for this endpoint. Keep the token secret.
3. Configure the Edge Function secrets in Supabase:
   - `SUPABASE_SERVICE_ROLE_KEY`: the project service-role key. Keep this only in Supabase; never put it in the ESP32 sketch.
   - `DEVICE_TOKENS`: a JSON object mapping device IDs to long, random tokens, for example `{"ESP32-A12":"replace-with-a-long-random-token"}`.
4. Copy `secrets.example.h` to `secrets.h` in this folder and fill in the Wi-Fi details, the function URL, the same device ID, and its matching device token. `secrets.h` is ignored by git.
5. Open `esp32_piezo.ino` in Arduino IDE, select your ESP32 board and port, then upload. Open Serial Monitor at 115200 baud to see connection and upload errors.

The function returns an error if the device is unknown, unassigned, paused, or the database insert fails. Confirm the Edge Function logs and the `readings` table when diagnosing a failed upload.
