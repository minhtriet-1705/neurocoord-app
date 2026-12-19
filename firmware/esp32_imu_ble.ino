/*
  NeuroCoord-PD  |  ESP32-C3 + MPU6050  ->  Bluetooth Low Energy  ->  web app

  Flash this sketch on BOTH boards. Change ROLE before uploading:
     "WRIST" for the board on the wrist
     "SHANK" for the board on the opposite lower leg

  Wiring (ESP32-C3 SuperMini / DevKitM-1 defaults, change SDA_PIN/SCL_PIN if needed):
     MPU6050 VCC -> 3V3, GND -> GND, SDA -> GPIO 8, SCL -> GPIO 9

  Packet sent 50 times per second (16 bytes, little-endian), must match js/config.js:
     uint32 t_ms | int16 ax ay az (milli-g) | int16 gx gy gz (0.1 deg/s)

  Board package: "esp32" by Espressif (Arduino Boards Manager). Uses the built-in BLE library.
*/
#include <Wire.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLE2902.h>

#define ROLE "WRIST"            // <-- change to "SHANK" for the leg board
#define SDA_PIN 8
#define SCL_PIN 9

#define SERVICE_UUID "6e1c0001-8d2a-4b8e-9c3f-2a1b5c7d9e01"
#define CHAR_UUID    "6e1c0002-8d2a-4b8e-9c3f-2a1b5c7d9e01"

const uint8_t MPU_ADDR = 0x68;
const uint32_t PERIOD_MS = 20;  // 50 Hz

BLECharacteristic *imuChar = nullptr;
volatile bool clientConnected = false;

struct __attribute__((packed)) Packet {
  uint32_t t;
  int16_t ax, ay, az;   // milli-g
  int16_t gx, gy, gz;   // 0.1 deg/s
};

class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *s) override { clientConnected = true; }
  void onDisconnect(BLEServer *s) override {
    clientConnected = false;
    s->getAdvertising()->start();         // let the app reconnect
  }
};

void mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

void setupMPU() {
  mpuWrite(0x6B, 0x00);  // wake up
  mpuWrite(0x1A, 0x03);  // digital low-pass filter ~44 Hz
  mpuWrite(0x1B, 0x08);  // gyro  +/-500 deg/s  -> 65.5 LSB per deg/s
  mpuWrite(0x1C, 0x08);  // accel +/-4 g        -> 8192 LSB per g
}

bool readMPU(Packet &p) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU_ADDR, (uint8_t)14) != 14) return false;
  uint8_t b[14];
  for (int i = 0; i < 14; i++) b[i] = Wire.read();
  int16_t raw[7];
  for (int i = 0; i < 7; i++) raw[i] = (int16_t)((b[2 * i] << 8) | b[2 * i + 1]);
  // raw: ax ay az temp gx gy gz
  p.ax = (int16_t)(raw[0] / 8192.0f * 1000.0f);
  p.ay = (int16_t)(raw[1] / 8192.0f * 1000.0f);
  p.az = (int16_t)(raw[2] / 8192.0f * 1000.0f);
  p.gx = (int16_t)(raw[4] / 65.5f * 10.0f);
  p.gy = (int16_t)(raw[5] / 65.5f * 10.0f);
  p.gz = (int16_t)(raw[6] / 65.5f * 10.0f);
  return true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(400000);
  setupMPU();

  BLEDevice::init("NeuroCoord-" ROLE);
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  BLEService *service = server->createService(SERVICE_UUID);
  imuChar = service->createCharacteristic(CHAR_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  imuChar->addDescriptor(new BLE2902());
  service->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  Serial.println("Advertising as NeuroCoord-" ROLE);
}

void loop() {
  static uint32_t last = 0;
  uint32_t now = millis();
  if (now - last < PERIOD_MS) return;
  last += PERIOD_MS;
  if (now - last > 200) last = now;       // catch up after a long stall

  Packet p;
  p.t = now;
  if (!readMPU(p)) return;
  if (clientConnected) {
    imuChar->setValue((uint8_t *)&p, sizeof(Packet));
    imuChar->notify();
  }
}
