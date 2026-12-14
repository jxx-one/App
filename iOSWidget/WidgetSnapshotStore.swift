import Foundation

// 小组件只读取主 App（网页层）预先算好的快照，绝不在这里重算预算。
// 快照由网页层写入 App Group 容器中的 widget.json。

enum PocketWidgetShared {
    static let appGroupIdentifier = "group.com.dailypocket.app"
    static let snapshotFileName = "widget.json"
    /// 无数据时多久重新取一次，用来跨天后及时提示「打开日余更新」。
    static let refreshInterval: TimeInterval = 30 * 60
}

struct WidgetSnapshot: Decodable {
    let today: String
    let left: Int
    let limit: Int
    let over: Int
    let daysLeft: Int
    let expired: Bool
    let planStart: String?
    let planEnd: String?
    let updatedAt: Double?

    private enum CodingKeys: String, CodingKey {
        case today, left, limit, over, daysLeft, expired, planStart, planEnd, updatedAt
    }

    init(
        today: String,
        left: Int,
        limit: Int,
        over: Int,
        daysLeft: Int,
        expired: Bool,
        planStart: String?,
        planEnd: String?,
        updatedAt: Double?
    ) {
        self.today = today
        self.left = left
        self.limit = limit
        self.over = over
        self.daysLeft = daysLeft
        self.expired = expired
        self.planStart = planStart
        self.planEnd = planEnd
        self.updatedAt = updatedAt
    }

    // 网页用 JS 写入，数字可能带小数点（如 1234.0），这里统一按最接近的整数分解析。
    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        today = try container.decode(String.self, forKey: .today)
        left = Self.cents(from: try container.decodeIfPresent(Double.self, forKey: .left))
        limit = Self.cents(from: try container.decodeIfPresent(Double.self, forKey: .limit))
        over = Self.cents(from: try container.decodeIfPresent(Double.self, forKey: .over))
        daysLeft = Self.cents(from: try container.decodeIfPresent(Double.self, forKey: .daysLeft))
        expired = (try container.decodeIfPresent(Bool.self, forKey: .expired)) ?? false
        planStart = try container.decodeIfPresent(String.self, forKey: .planStart)
        planEnd = try container.decodeIfPresent(String.self, forKey: .planEnd)
        updatedAt = try container.decodeIfPresent(Double.self, forKey: .updatedAt)
    }

    private static func cents(from value: Double?) -> Int {
        guard let value, value.isFinite else { return 0 }
        return Int(value.rounded())
    }
}

enum WidgetState {
    case ready(WidgetSnapshot)
    case stale(WidgetSnapshot)
    case empty
    case unavailable
    case placeholder

    static let placeholderState = WidgetState.placeholder
}

enum WidgetSnapshotStore {
    /// 读取失败、容器缺失、JSON 损坏一律降级成占位状态，绝不抛错到 UI。
    static func load(now: Date = Date()) -> WidgetState {
        guard let containerURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: PocketWidgetShared.appGroupIdentifier
        ) else {
            return .unavailable
        }
        let fileURL = containerURL.appendingPathComponent(PocketWidgetShared.snapshotFileName, isDirectory: false)
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return .empty }

        do {
            let data = try Data(contentsOf: fileURL)
            guard !data.isEmpty else { return .empty }
            let snapshot = try JSONDecoder().decode(WidgetSnapshot.self, from: data)
            if snapshot.today == WidgetFormat.dayString(now) {
                return .ready(snapshot)
            }
            return .stale(snapshot)
        } catch {
            return .unavailable
        }
    }
}

enum WidgetFormat {
    private static let posixLocale = Locale(identifier: "en_US_POSIX")

    /// 本地日历的 yyyy-MM-dd，用来和快照里的 today 比较，跨天即判定为过期。
    static func dayString(_ date: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        let year = components.year ?? 0
        let month = components.month ?? 0
        let day = components.day ?? 0
        return String(format: "%04d-%02d-%02d", year, month, day)
    }

    /// 分 ->「12.34」，千分位分组，不带货币符号。
    static func money(_ cents: Int) -> String {
        let isNegative = cents < 0
        let magnitude = isNegative ? -cents : cents
        let yuan = magnitude / 100
        let fraction = magnitude % 100
        let sign = isNegative ? "-" : ""
        return sign + grouped(yuan) + "." + String(format: "%02d", fraction)
    }

    private static func grouped(_ value: Int) -> String {
        let characters = Array(String(value))
        var output = ""
        for (index, character) in characters.enumerated() {
            if index > 0 && (characters.count - index) % 3 == 0 {
                output.append(",")
            }
            output.append(character)
        }
        return output
    }

    /// 「2026年12月14日」形式，用于展示计划区间与上次更新时间。
    static func chineseDate(_ iso: String) -> String {
        let parts = iso.split(separator: "-")
        guard parts.count == 3,
              let month = Int(parts[1]),
              let day = Int(parts[2]) else { return iso }
        return "\(month)月\(day)日"
    }

    static func chineseTime(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "M月d日 HH:mm"
        return formatter.string(from: date)
    }

    static func date(fromMilliseconds value: Double?) -> Date? {
        guard let value, value.isFinite, value > 0 else { return nil }
        return Date(timeIntervalSince1970: value / 1000)
    }
}
