import SwiftUI
import WidgetKit

// MARK: - 时间线条目

struct PocketEntry: TimelineEntry {
    let date: Date
    let state: WidgetState

    static let placeholder = PocketEntry(date: Date(), state: .placeholder)
}

struct PocketProvider: TimelineProvider {
    func placeholder(in context: Context) -> PocketEntry {
        .placeholder
    }

    func getSnapshot(in context: Context, completion: @escaping (PocketEntry) -> Void) {
        completion(PocketEntry(date: Date(), state: WidgetSnapshotStore.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PocketEntry>) -> Void) {
        let now = Date()
        let entry = PocketEntry(date: now, state: WidgetSnapshotStore.load(now: now))
        let next = now.addingTimeInterval(PocketWidgetShared.refreshInterval)
        completion(Timeline(entries: [entry], policy: .after(next)))
    }
}

// MARK: - 配色

private struct PocketPalette {
    let colorScheme: ColorScheme

    var title: Color {
        colorScheme == .dark ? Color.white.opacity(0.72) : Color(red: 0.42, green: 0.47, blue: 0.42)
    }

    var amount: Color {
        colorScheme == .dark ? Color.white : Color(red: 0.13, green: 0.20, blue: 0.16)
    }

    var secondary: Color {
        colorScheme == .dark ? Color.white.opacity(0.66) : Color(red: 0.45, green: 0.50, blue: 0.44)
    }

    var accent: Color {
        colorScheme == .dark ? Color(red: 0.95, green: 0.66, blue: 0.55) : Color(red: 0.78, green: 0.38, blue: 0.28)
    }

    var background: LinearGradient {
        if colorScheme == .dark {
            return LinearGradient(
                colors: [Color(red: 0.11, green: 0.16, blue: 0.13), Color(red: 0.06, green: 0.10, blue: 0.08)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
        }
        return LinearGradient(
            colors: [Color(red: 0.97, green: 0.98, blue: 0.95), Color(red: 0.89, green: 0.93, blue: 0.87)],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }
}

private extension View {
    // iOS 17 起必须用 containerBackground，之前版本用 background 兜底。
    @ViewBuilder
    func pocketBackground(_ style: LinearGradient) -> some View {
        if #available(iOS 17.0, *) {
            self.containerBackground(style, for: .widget)
        } else {
            self.background(style)
        }
    }
}

// MARK: - 数字块

private struct AmountBlock: View {
    let left: Int
    let palette: PocketPalette
    let size: CGFloat
    let title: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(palette.title)
                .lineLimit(1)

            HStack(alignment: .firstTextBaseline, spacing: 1) {
                Text("¥")
                    .font(.system(size: size * 0.52, weight: .medium))
                    .foregroundColor(palette.amount)
                Text(WidgetFormat.money(left))
                    .font(.system(size: size, weight: .semibold).monospacedDigit())
                    .foregroundColor(palette.amount)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.55)
        }
    }
}

private struct StatusLine: View {
    let snapshot: WidgetSnapshot
    let palette: PocketPalette

    var body: some View {
        if snapshot.expired {
            Text("本期已结束")
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(palette.secondary)
                .lineLimit(1)
        } else if snapshot.over > 0 {
            Text("已超 ¥" + WidgetFormat.money(snapshot.over))
                .font(.system(size: 11, weight: .medium).monospacedDigit())
                .foregroundColor(palette.accent)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        } else {
            Text("今日额度 ¥" + WidgetFormat.money(snapshot.limit))
                .font(.system(size: 11, weight: .medium).monospacedDigit())
                .foregroundColor(palette.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
    }
}

// MARK: - 正常状态

private struct SnapshotView: View {
    let snapshot: WidgetSnapshot
    let family: WidgetFamily
    let palette: PocketPalette

    private var title: String {
        if snapshot.expired { return "本期已结束" }
        return snapshot.over > 0 ? "今天已超出" : "今天还能花"
    }

    var body: some View {
        if family == .systemMedium {
            mediumBody
        } else {
            smallBody
        }
    }

    private var smallBody: some View {
        VStack(alignment: .leading, spacing: 0) {
            AmountBlock(left: snapshot.left, palette: palette, size: 27, title: title)
            Spacer(minLength: 4)
            StatusLine(snapshot: snapshot, palette: palette)
            Text("还剩 \(snapshot.daysLeft) 天")
                .font(.system(size: 10))
                .foregroundColor(palette.secondary)
                .lineLimit(1)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var mediumBody: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                AmountBlock(left: snapshot.left, palette: palette, size: 32, title: title)
                if snapshot.expired {
                    Text("时间区间已走完")
                        .font(.system(size: 11))
                        .foregroundColor(palette.secondary)
                } else {
                    StatusLine(snapshot: snapshot, palette: palette)
                }
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 6) {
                Text("剩余 \(snapshot.daysLeft) 天")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(palette.secondary)
                if snapshot.over > 0 && !snapshot.expired {
                    Text("额度 ¥" + WidgetFormat.money(snapshot.limit))
                        .font(.system(size: 10))
                        .foregroundColor(palette.secondary)
                        .minimumScaleFactor(0.7)
                }
                if let start = snapshot.planStart, let end = snapshot.planEnd {
                    Text(WidgetFormat.chineseDate(start) + " — " + WidgetFormat.chineseDate(end))
                        .font(.system(size: 10))
                        .foregroundColor(palette.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            }
        }
        .padding(15)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// MARK: - 过期状态（快照的日期和系统今天不一致）

private struct StaleView: View {
    let snapshot: WidgetSnapshot
    let family: WidgetFamily
    let palette: PocketPalette

    private var lastUpdate: String {
        guard let date = WidgetFormat.date(fromMilliseconds: snapshot.updatedAt) else { return "上次更新未知" }
        return "上次更新 " + WidgetFormat.chineseTime(date)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("打开日余更新")
                .font(.system(size: family == .systemMedium ? 17 : 15, weight: .semibold))
                .foregroundColor(palette.amount)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("数据停在 \(WidgetFormat.chineseDate(snapshot.today))")
                .font(.system(size: 11))
                .foregroundColor(palette.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            Text(lastUpdate)
                .font(.system(size: 10))
                .foregroundColor(palette.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// MARK: - 空状态 / 读不到

private struct NoticeView: View {
    let title: String
    let message: String
    let palette: PocketPalette

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 15, weight: .semibold))
                .foregroundColor(palette.amount)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
            Text(message)
                .font(.system(size: 11))
                .foregroundColor(palette.secondary)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
            Spacer(minLength: 0)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// MARK: - 骨架 / 预览占位

private struct PlaceholderView: View {
    let palette: PocketPalette

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("今天还能花")
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(palette.title)
            Text("¥ 00.00")
                .font(.system(size: 27, weight: .semibold).monospacedDigit())
                .foregroundColor(palette.amount)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Spacer(minLength: 0)
            Text("今日额度 ¥00.00")
                .font(.system(size: 11))
                .foregroundColor(palette.secondary)
        }
        .padding(14)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .redacted(reason: .placeholder)
    }
}

// MARK: - 小组件视图

struct PocketWidgetView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var colorScheme

    let entry: PocketEntry

    private var palette: PocketPalette {
        PocketPalette(colorScheme: colorScheme)
    }

    var body: some View {
        content(palette: palette)
            .pocketBackground(palette.background)
    }

    @ViewBuilder
    private func content(palette: PocketPalette) -> some View {
        switch entry.state {
        case .ready(let snapshot):
            SnapshotView(snapshot: snapshot, family: family, palette: palette)
        case .stale(let snapshot):
            StaleView(snapshot: snapshot, family: family, palette: palette)
        case .empty:
            NoticeView(title: "还没设定预算", message: "先在日余里设定预算", palette: palette)
        case .unavailable:
            NoticeView(title: "打开日余同步", message: "暂时读不到本机数据", palette: palette)
        case .placeholder:
            PlaceholderView(palette: palette)
        }
    }
}

// MARK: - 入口

@main
struct DailyPocketWidget: Widget {
    static let kind = "DailyPocketWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Self.kind, provider: PocketProvider()) { entry in
            PocketWidgetView(entry: entry)
        }
        .configurationDisplayName("日余 · 今日额度")
        .description("看一眼今天还能花多少。")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - 预览

private extension WidgetSnapshot {
    static let previewReady = WidgetSnapshot(
        today: WidgetFormat.dayString(Date()),
        left: 1234,
        limit: 3333,
        over: 0,
        daysLeft: 30,
        expired: false,
        planStart: "2026-12-14",
        planEnd: "2027-01-12",
        updatedAt: Date().timeIntervalSince1970 * 1000
    )

    static let previewOver = WidgetSnapshot(
        today: WidgetFormat.dayString(Date()),
        left: 0,
        limit: 3333,
        over: 1502,
        daysLeft: 12,
        expired: false,
        planStart: "2026-12-14",
        planEnd: "2027-01-12",
        updatedAt: Date().timeIntervalSince1970 * 1000
    )

    static let previewStale = WidgetSnapshot(
        today: "2026-12-01",
        left: 4211,
        limit: 3333,
        over: 0,
        daysLeft: 20,
        expired: false,
        planStart: "2026-11-20",
        planEnd: "2026-12-19",
        updatedAt: 1764500000000
    )
}

struct DailyPocketWidget_Previews: PreviewProvider {
    static var previews: some View {
        Group {
            PocketWidgetView(entry: PocketEntry(date: Date(), state: .ready(.previewReady)))
                .previewContext(WidgetPreviewContext(family: .systemSmall))
            PocketWidgetView(entry: PocketEntry(date: Date(), state: .ready(.previewOver)))
                .previewContext(WidgetPreviewContext(family: .systemMedium))
            PocketWidgetView(entry: PocketEntry(date: Date(), state: .stale(.previewStale)))
                .previewContext(WidgetPreviewContext(family: .systemSmall))
            PocketWidgetView(entry: PocketEntry(date: Date(), state: .empty))
                .previewContext(WidgetPreviewContext(family: .systemMedium))
            PocketWidgetView(entry: PocketEntry(date: Date(), state: .placeholder))
                .previewContext(WidgetPreviewContext(family: .systemSmall))
        }
        .previewLayout(.sizeThatFits)
    }
}
