/*
 * Fry-Q Monitor — Arduino Firmware
 * Reads an analog pH probe, computes an Oil Health Index (Fry-Q score),
 * displays it on a 16x2 LCD, and streams JSON over USB serial.
 *
 * WIRING TABLE
 * ============
 * Component                  Arduino Pin
 * ----------------------------------------
 * LCD RS (pin 4)             D12
 * LCD E  (pin 6)             D11
 * LCD D4 (pin 11)            D5
 * LCD D5 (pin 12)            D4
 * LCD D6 (pin 13)            D3
 * LCD D7 (pin 14)            D2
 * LCD Backlight (pin 15/A)   D9 via 220 Ω resistor; pin 16/K to GND
 * LCD Contrast  (pin 3/V0)   Wiper of 10 kΩ pot (ends to 5V & GND)
 * LCD VSS (pin 1)            GND
 * LCD VDD (pin 2)            5V
 * Push button                D8 (INPUT_PULLUP; other leg to GND)
 * pH module signal           A0 (module VCC→5V, GND→GND)
 * RGB LED Red   (common-cath) D7 via 220 Ω resistor
 * RGB LED Green               D6 via 220 Ω resistor
 * RGB LED Blue                D10 via 220 Ω resistor
 * RGB LED common cathode      GND
 *
 * TWO-POINT pH CALIBRATION
 * ========================
 * 1. Immerse the probe in pH 4.00 buffer solution; wait for a stable reading.
 *    Record the ADC value shown on serial ("adcRaw" in the READING state JSON)
 *    and set ADC_CAL_PH4 to that value.
 * 2. Rinse the probe, immerse in pH 7.00 buffer solution; repeat and set
 *    ADC_CAL_PH7 to that ADC value.
 * 3. Re-flash the board. The pH reading should now read 4.00 and 7.00 exactly
 *    in each buffer.
 *
 * Default values below assume a typical 5 V Chinese pH module:
 *   pH 4.0 ≈ 3.03 V → ADC ≈ 620
 *   pH 7.0 ≈ 2.50 V → ADC ≈ 511
 */

#include <LiquidCrystal.h>

// ── Pin assignments ──────────────────────────────────────────────────────────
#define PIN_LCD_RS   12
#define PIN_LCD_E    11
#define PIN_LCD_D4    5
#define PIN_LCD_D5    4
#define PIN_LCD_D6    3
#define PIN_LCD_D7    2
#define PIN_BL        9
#define PIN_BTN       8
#define PIN_PH       A0
#define PIN_RGB_R     7
#define PIN_RGB_G     6
#define PIN_RGB_B    10

// ── Two-point pH calibration constants (edit these after calibrating) ────────
#define PH_CAL_LOW    4.0f   // pH of the low-point buffer solution
#define PH_CAL_HIGH   7.0f   // pH of the high-point buffer solution
#define ADC_CAL_PH4   620    // ADC count with probe in pH 4.00 buffer
#define ADC_CAL_PH7   511    // ADC count with probe in pH 7.00 buffer

// ── Timing ───────────────────────────────────────────────────────────────────
#define READING_MS  20000UL  // 20 s reading/sampling phase
#define RESULT_MS   15000UL  // 15 s result display phase
#define SAMPLE_MS      200UL // sample ADC every 200 ms
#define DEBOUNCE_MS     50UL // button debounce window

// ── State machine ────────────────────────────────────────────────────────────
enum State { READING, RESULT };
State     currentState;
unsigned long stateStart    = 0;
unsigned long lastSampleMs  = 0;
long          adcSum        = 0;
int           adcCount      = 0;

// Last computed result
float lastPH   = 0.0f;
int   lastFryQ = 0;
char  lastStatus[8] = "---";

// ── Button debounce ───────────────────────────────────────────────────────────
bool prevBtnRaw        = HIGH;
bool btnState          = HIGH;
unsigned long debounceStart = 0;

// ── LCD ───────────────────────────────────────────────────────────────────────
LiquidCrystal lcd(PIN_LCD_RS, PIN_LCD_E,
                  PIN_LCD_D4, PIN_LCD_D5, PIN_LCD_D6, PIN_LCD_D7);

// ── RGB helpers ───────────────────────────────────────────────────────────────
void rgbOff()  { digitalWrite(PIN_RGB_R, LOW);  digitalWrite(PIN_RGB_G, LOW);  digitalWrite(PIN_RGB_B, LOW); }
void rgbBlue() { rgbOff(); digitalWrite(PIN_RGB_B, HIGH); }
void rgbGreen(){ rgbOff(); digitalWrite(PIN_RGB_G, HIGH); }
void rgbRed()  { rgbOff(); digitalWrite(PIN_RGB_R, HIGH); }

// ── Classification ────────────────────────────────────────────────────────────
void classify(int fryq, char *out) {
  if      (fryq >= 85) strcpy(out, "FRESH");
  else if (fryq >= 45) strcpy(out, "GOOD");
  else                 strcpy(out, "BAD");
}

// ── pH conversion (two-point linear interpolation) ───────────────────────────
float adcToPH(float adcVal) {
  // slope: (pH_high - pH_low) / (ADC_high - ADC_low)
  // Higher pH = lower ADC (lower voltage on this module type)
  float slope = (PH_CAL_HIGH - PH_CAL_LOW) / ((float)ADC_CAL_PH7 - (float)ADC_CAL_PH4);
  return PH_CAL_LOW + slope * (adcVal - (float)ADC_CAL_PH4);
}

// ── Enter READING phase ───────────────────────────────────────────────────────
void enterReading() {
  currentState = READING;
  stateStart   = millis();
  adcSum       = 0;
  adcCount     = 0;

  lcd.clear();
  lcd.setCursor(0, 0); lcd.print("  Fry-Q Monitor ");
  lcd.setCursor(0, 1); lcd.print("  Reading...    ");

  rgbBlue();

  Serial.println(F("{\"state\":\"READING\"}"));
}

// ── Enter RESULT phase ────────────────────────────────────────────────────────
void enterResult() {
  currentState = RESULT;
  stateStart   = millis();

  float adcAvg = (adcCount > 0) ? ((float)adcSum / adcCount) : (float)((ADC_CAL_PH4 + ADC_CAL_PH7) / 2);
  lastPH       = adcToPH(adcAvg);
  lastPH       = constrain(lastPH, 0.0f, 14.0f);

  // Fry-Q: 0 at pH 4 (rancid), 100 at pH 7 (fresh)
  lastFryQ = (int)constrain(((lastPH - PH_CAL_LOW) / (PH_CAL_HIGH - PH_CAL_LOW)) * 100.0f, 0.0f, 100.0f);
  classify(lastFryQ, lastStatus);

  // LCD row 0: "pH X.XX  OHI:NNN"
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("pH ");
  lcd.print(lastPH, 2);
  lcd.print("  OHI:");
  if (lastFryQ < 10)  lcd.print(" ");
  if (lastFryQ < 100) lcd.print(" ");
  lcd.print(lastFryQ);

  // LCD row 1: status word, padded to 16 chars
  lcd.setCursor(0, 1);
  char row2[17];
  snprintf(row2, sizeof(row2), "  %-14s", lastStatus);
  lcd.print(row2);

  // RGB: green for FRESH/GOOD, red for BAD
  if (lastFryQ >= 45) rgbGreen(); else rgbRed();

  // One JSON line to serial
  char buf[80];
  // Use dtostrf for AVR float formatting
  char phStr[8];
  dtostrf(lastPH, 4, 2, phStr);
  snprintf(buf, sizeof(buf),
           "{\"ph\":%s,\"fryq\":%d,\"status\":\"%s\",\"state\":\"RESULT\"}",
           phStr, lastFryQ, lastStatus);
  Serial.println(buf);
}

// ── setup ─────────────────────────────────────────────────────────────────────
void setup() {
  Serial.begin(9600);

  pinMode(PIN_BL,    OUTPUT); digitalWrite(PIN_BL, HIGH);
  pinMode(PIN_RGB_R, OUTPUT);
  pinMode(PIN_RGB_G, OUTPUT);
  pinMode(PIN_RGB_B, OUTPUT);
  pinMode(PIN_BTN,   INPUT_PULLUP);

  lcd.begin(16, 2);
  lcd.clear();

  enterReading();
}

// ── loop ──────────────────────────────────────────────────────────────────────
void loop() {
  unsigned long now = millis();

  // ── Button debounce ────────────────────────────────────────────────────────
  bool rawBtn = digitalRead(PIN_BTN);
  if (rawBtn != prevBtnRaw) {
    debounceStart = now;
    prevBtnRaw = rawBtn;
  }
  if ((now - debounceStart) > DEBOUNCE_MS) {
    if (btnState == HIGH && rawBtn == LOW) {
      // Rising edge: button pressed — jump to fresh READING
      btnState = LOW;
      enterReading();
      return;
    }
    if (btnState == LOW && rawBtn == HIGH) {
      btnState = HIGH;
    }
  }

  // ── State machine ──────────────────────────────────────────────────────────
  if (currentState == READING) {
    // Sample ADC at regular intervals
    if ((now - lastSampleMs) >= SAMPLE_MS) {
      lastSampleMs = now;
      adcSum  += analogRead(PIN_PH);
      adcCount++;
    }
    // Transition to RESULT after 20 s
    if ((now - stateStart) >= READING_MS) {
      enterResult();
    }
  } else {
    // RESULT: stay for 15 s then loop back
    if ((now - stateStart) >= RESULT_MS) {
      enterReading();
    }
  }
}
