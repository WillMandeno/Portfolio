// Finds which city this Mac is in and, when it has changed, writes it to the portfolio site's
// Vercel Edge Config store for the globe on the contact screen. Only the city and the city's
// centre are sent, never this Mac's exact position. Run every few hours by launchd.

import CoreLocation
import Foundation
import MapKit

let support = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/WhereAmI")
let configFile = support.appendingPathComponent("config.json")
let lastSentFile = support.appendingPathComponent("last-sent.json")
let keychainService = "where-am-i-vercel-token"
let timeoutSeconds = 60.0
/** Within this distance of a major city, show that city rather than the suburb or town. */
let snapToCityMetres = 80_000.0

struct Config: Decodable {
  let edgeConfigId: String
  let teamId: String?
  /** The team's URL name, as in vercel.com/<teamSlug>; an alternative to teamId. */
  let teamSlug: String?
}

struct Here: Codable, Equatable {
  let city: String
  let country: String
  let lon: Double
  let lat: Double
}

func log(_ message: String) {
  FileHandle.standardError.write("\(ISO8601DateFormatter().string(from: Date())) \(message)\n".data(using: .utf8)!)
}

func finish(_ code: Int32, _ message: String) -> Never {
  log(message)
  exit(code)
}

/** The Vercel access token, kept in the login keychain rather than on disk. */
func vercelToken() -> String? {
  let security = Process()
  security.executableURL = URL(fileURLWithPath: "/usr/bin/security")
  security.arguments = ["find-generic-password", "-s", keychainService, "-w"]
  let output = Pipe()
  security.standardOutput = output
  security.standardError = Pipe()
  guard (try? security.run()) != nil else { return nil }
  security.waitUntilExit()
  guard security.terminationStatus == 0 else { return nil }
  let token = String(data: output.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
  return token?.isEmpty == false ? token : nil
}

/** Writes the city, creating the item the first time. */
func upload(_ here: Here, config: Config, token: String) {
  var url = URLComponents(string: "https://api.vercel.com/v1/edge-config/\(config.edgeConfigId)/items")!
  if let team = config.teamId { url.queryItems = [URLQueryItem(name: "teamId", value: team)] }
  else if let team = config.teamSlug { url.queryItems = [URLQueryItem(name: "slug", value: team)] }
  var request = URLRequest(url: url.url!)
  request.httpMethod = "PATCH"
  request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
  request.setValue("application/json", forHTTPHeaderField: "Content-Type")
  let value: [String: Any] = [
    "city": here.city, "country": here.country, "lon": here.lon, "lat": here.lat,
    "updated": ISO8601DateFormatter().string(from: Date()),
  ]
  request.httpBody = try! JSONSerialization.data(withJSONObject: ["items": [["operation": "upsert", "key": "location", "value": value]]])
  URLSession.shared.dataTask(with: request) { data, response, error in
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard error == nil, (200..<300).contains(status) else {
      let body = data.flatMap { String(data: $0, encoding: .utf8) } ?? error?.localizedDescription ?? ""
      finish(1, "Upload failed (\(status)): \(body)")
    }
    try? JSONEncoder().encode(here).write(to: lastSentFile)
    finish(0, "Now showing \(here.city), \(here.country)")
  }.resume()
}

/**
 * The major cities macOS lists in its time zone table (Sydney, Auckland, London and about 400
 * more), with their positions, so a suburb shows as the city it belongs to.
 */
func majorCities() -> [(name: String, location: CLLocation)] {
  guard let table = try? String(contentsOfFile: "/usr/share/zoneinfo/zone.tab", encoding: .utf8) else { return [] }
  // Positions are written as ±DDMM[SS]±DDDMM[SS].
  func degrees(_ text: Substring, degreeDigits: Int) -> Double? {
    guard let sign = text.first, sign == "+" || sign == "-" else { return nil }
    let digits = Array(text.dropFirst())
    let part = { (from: Int, count: Int) -> Double in Double(String(digits[from..<min(from + count, digits.count)])) ?? 0 }
    var value = part(0, degreeDigits) + part(degreeDigits, 2) / 60
    if digits.count > degreeDigits + 2 { value += part(degreeDigits + 2, 2) / 3600 }
    return sign == "-" ? -value : value
  }
  return table.split(separator: "\n").compactMap { line in
    guard !line.hasPrefix("#") else { return nil }
    let fields = line.split(separator: "\t")
    guard fields.count >= 3 else { return nil }
    let position = fields[1]
    guard let split = position.dropFirst().firstIndex(where: { $0 == "+" || $0 == "-" }) else { return nil }
    let latText = position[..<split]
    guard let lat = degrees(latText, degreeDigits: 2), let lon = degrees(position[split...], degreeDigits: 3) else { return nil }
    let name = fields[2].split(separator: "/").last!.replacingOccurrences(of: "_", with: " ")
    return (name, CLLocation(latitude: lat, longitude: lon))
  }
}

/** The town or city, and country, at a point. A council area or region would read oddly on the globe, so those give nil. */
func name(_ location: CLLocation, then: @escaping ((city: String, country: String)?) -> Void) {
  MKReverseGeocodingRequest(location: location)!.getMapItems { items, _ in
    let names = items?.first?.addressRepresentations
    guard let city = names?.cityName, let country = names?.regionName else { return then(nil) }
    then((city, country))
  }
}

/** Where a named town or city's centre is. */
func centre(of place: (city: String, country: String), then: @escaping (CLLocation?) -> Void) {
  MKGeocodingRequest(addressString: "\(place.city), \(place.country)")!.getMapItems { items, _ in then(items?.first?.location) }
}

final class Finder: NSObject, CLLocationManagerDelegate {
  let manager = CLLocationManager()
  let onFound: (Here) -> Void
  var asked = false

  init(onFound: @escaping (Here) -> Void) {
    self.onFound = onFound
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyThreeKilometers
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    switch manager.authorizationStatus {
    case .authorizedAlways, .authorized:
      guard !asked else { return }
      asked = true
      manager.requestLocation()
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
    default:
      finish(2, "Location access is off for WhereAmI: turn it on in System Settings > Privacy & Security > Location Services")
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last else { return }
    let nearest = majorCities().min { $0.location.distance(from: location) < $1.location.distance(from: location) }
    if let city = nearest, city.location.distance(from: location) < snapToCityMetres {
      return name(location) { place in self.found((city.name, place?.country ?? ""), at: city.location) }
    }
    name(location) { first in
      guard let first else { finish(1, "No town or city name for this place; trying again next run") }
      // A first name can be a ward or district around a town. Its centre is named after the town itself, so name that too.
      centre(of: first) { middle in
        guard let middle else { return self.found(first, fallback: location) }
        name(middle) { second in self.found(second ?? first, fallback: location) }
      }
    }
  }

  func found(_ place: (city: String, country: String), at point: CLLocation) {
    let round = { (value: Double) in (value * 100).rounded() / 100 }
    onFound(Here(city: place.city, country: place.country, lon: round(point.coordinate.longitude), lat: round(point.coordinate.latitude)))
  }

  /** Reports the town with its centre, found from its name, rather than where this Mac is. */
  func found(_ place: (city: String, country: String), fallback: CLLocation) {
    centre(of: place) { middle in self.found(place, at: middle ?? fallback) }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    finish(1, "No location: \(error.localizedDescription)")
  }
}

try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)

// With --dry-run, only say which city it finds: nothing is read from the keychain or sent.
if CommandLine.arguments.contains("--dry-run") {
  let finder = Finder { here in finish(0, "Found \(here.city), \(here.country) (\(here.lat), \(here.lon)); dry run, nothing sent") }
  DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSeconds) { finish(1, "Timed out waiting for a location") }
  finder.locationManagerDidChangeAuthorization(finder.manager)
  RunLoop.main.run()
}

guard let configData = try? Data(contentsOf: configFile), let config = try? JSONDecoder().decode(Config.self, from: configData) else {
  finish(3, "Missing or unreadable \(configFile.path)")
}
guard let token = vercelToken() else { finish(3, "No Vercel token in the keychain under \(keychainService)") }

let finder = Finder { here in
  let last = (try? Data(contentsOf: lastSentFile)).flatMap { try? JSONDecoder().decode(Here.self, from: $0) }
  if last?.city == here.city && last?.country == here.country { finish(0, "Still in \(here.city); nothing to send") }
  upload(here, config: config, token: token)
}
DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSeconds) { finish(1, "Timed out waiting for a location") }
finder.locationManagerDidChangeAuthorization(finder.manager)
RunLoop.main.run()
