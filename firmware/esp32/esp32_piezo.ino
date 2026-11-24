#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <string.h>
#include "secrets.h"

constexpr int PIEZO_PIN = 32;
constexpr int LCD_SDA_PIN = 21;
constexpr int LCD_SCL_PIN = 22;
constexpr uint8_t LCD_ADDRESS = 0x27;
constexpr uint8_t LCD_COLUMNS = 20;
constexpr uint8_t LCD_ROWS = 4;
constexpr uint32_t SAMPLE_INTERVAL_MS = 20;
constexpr uint32_t REPORT_INTERVAL_MS = 5000;
constexpr float NOISE_FLOOR_MV = 15.0f;
constexpr float FULL_SCALE_MOVEMENT_MV = 500.0f;
constexpr float MINOR_MOVEMENT_SCORE = 10.0f;
constexpr float MAJOR_MOVEMENT_SCORE = 50.0f;

LiquidCrystal_I2C lcd(LCD_ADDRESS, LCD_COLUMNS, LCD_ROWS);

const char SUPABASE_ROOT_CA[] PROGMEM = R"PEM(
-----BEGIN CERTIFICATE-----
MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD
VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG
A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw
WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz
IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi
AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi
QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR
HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW
BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D
9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8
p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD
-----END CERTIFICATE-----
)PEM";

uint32_t lastSampleAt = 0;
uint32_t windowStartedAt = 0;
uint32_t minMillivolts = UINT32_MAX;
uint32_t maxMillivolts = 0;
float lastMovementScore = 0.0f;
float lastVoltagePeakMv = 0.0f;
String wifiStatus = "Connecting";
String uploadStatus = "Waiting";

void lcdLine(uint8_t row, String message) {
  if (row >= LCD_ROWS) return;
  if (message.length() > LCD_COLUMNS) message.remove(LCD_COLUMNS);

  lcd.setCursor(0, row);
  lcd.print(message);
  for (size_t i = message.length(); i < LCD_COLUMNS; i++) {
    lcd.print(' ');
  }
}

void updateLcd() {
  lcdLine(0, "PRESSURE MONITOR");
  lcdLine(1, "Peak: " + String(lastVoltagePeakMv / 1000.0f, 2) + " V");
  lcdLine(2, "Movement: " + String(lastMovementScore, 1) + "/100");
  lcdLine(3, "WiFi:" + wifiStatus + " " + uploadStatus);
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Connecting to Wi-Fi");
  wifiStatus = "Connecting";
  lcdLine(3, "WiFi: Connecting");

  const uint32_t startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < 30000) {
    delay(500);
    Serial.print('.');
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    wifiStatus = "Connected";
    Serial.println("Wi-Fi connected");
    Serial.println(WiFi.localIP());
  } else {
    wifiStatus = "Offline";
    Serial.println("Wi-Fi connection timed out; will retry");
  }
  updateLcd();
}

bool postReading(float movementScore, float voltagePeakMv) {
  if (WiFi.status() != WL_CONNECTED) {
    uploadStatus = "No WiFi";
    return false;
  }

  const char* eventType = nullptr;
  if (movementScore >= MAJOR_MOVEMENT_SCORE) {
    eventType = "major";
  } else if (movementScore >= MINOR_MOVEMENT_SCORE) {
    eventType = "minor";
  }

  char payload[160];
  if (eventType) {
    snprintf(
      payload,
      sizeof(payload),
      "{\"movement_score\":%.2f,\"voltage_peak\":%.2f,\"event_type\":\"%s\"}",
      movementScore,
      voltagePeakMv,
      eventType
    );
  } else {
    snprintf(
      payload,
      sizeof(payload),
      "{\"movement_score\":%.2f,\"voltage_peak\":%.2f,\"event_type\":null}",
      movementScore,
      voltagePeakMv
    );
  }

  WiFiClientSecure tlsClient;
  tlsClient.setCACert(SUPABASE_ROOT_CA);

  HTTPClient http;
  if (!http.begin(tlsClient, SUPABASE_FUNCTION_URL)) {
    Serial.println("Could not start HTTPS request");
    return false;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-id", DEVICE_ID);
  http.addHeader("x-device-token", DEVICE_TOKEN);
  const int status = http.POST(reinterpret_cast<uint8_t*>(payload), strlen(payload));
  const String response = http.getString();
  http.end();

  if (status < 200 || status >= 300) {
    uploadStatus = "Failed";
    Serial.printf("Reading upload failed (HTTP %d): %s\n", status, response.c_str());
    return false;
  }

  uploadStatus = "Uploaded";
  Serial.printf("Reading uploaded (score %.1f, peak %.1f mV)\n", movementScore, voltagePeakMv);
  return true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin(LCD_SDA_PIN, LCD_SCL_PIN);
  lcd.init();
  lcd.backlight();
  lcdLine(0, "PRESSURE MONITOR");
  lcdLine(1, "Starting ESP32...");
  lcdLine(2, "Piezo: GPIO 32");
  lcdLine(3, "Please wait");

  analogReadResolution(12);
  analogSetPinAttenuation(PIEZO_PIN, ADC_11db);
  connectWiFi();
  windowStartedAt = millis();
}

void loop() {
  const uint32_t now = millis();

  if (now - lastSampleAt >= SAMPLE_INTERVAL_MS) {
    lastSampleAt = now;
    const uint32_t sampleMv = static_cast<uint32_t>(analogReadMilliVolts(PIEZO_PIN));
    if (sampleMv < minMillivolts) minMillivolts = sampleMv;
    if (sampleMv > maxMillivolts) maxMillivolts = sampleMv;
  }

  if (now - windowStartedAt >= REPORT_INTERVAL_MS) {
    const float peakToPeakMv = static_cast<float>(maxMillivolts - minMillivolts);
    const float activeMv = peakToPeakMv > NOISE_FLOOR_MV
      ? peakToPeakMv - NOISE_FLOOR_MV
      : 0.0f;
    const float movementScore = min(100.0f, activeMv * 100.0f / FULL_SCALE_MOVEMENT_MV);
    const float voltagePeakMv = peakToPeakMv / 2.0f;

    connectWiFi();
    lastMovementScore = movementScore;
    lastVoltagePeakMv = voltagePeakMv;
    postReading(movementScore, voltagePeakMv);
    updateLcd();

    minMillivolts = UINT32_MAX;
    maxMillivolts = 0;
    windowStartedAt = millis();
  }

  delay(1);
}
