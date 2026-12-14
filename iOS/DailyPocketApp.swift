import SwiftUI

@main
struct DailyPocketApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var webViewModel = WebViewModel()

    var body: some Scene {
        WindowGroup {
            PocketRootView(model: webViewModel)
        }
        .onChange(of: scenePhase) { phase in
            guard phase == .active else { return }
            webViewModel.notifyPocketActive()
        }
    }
}

// 在 View 作用域里读取 colorScheme，让底色跟随系统深/浅模式。
private struct PocketRootView: View {
    @ObservedObject var model: WebViewModel
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        WebViewScreen(model: model)
            .background(PocketColors.surface(for: colorScheme))
            .ignoresSafeArea(.container, edges: .all)
    }
}

private enum PocketColors {
    // 浅色保持 rgb(245,246,241)，深色使用 rgb(18,24,20)，随系统外观切换。
    static func surface(for colorScheme: ColorScheme) -> Color {
        switch colorScheme {
        case .dark:
            return Color(red: 18.0 / 255.0, green: 24.0 / 255.0, blue: 20.0 / 255.0)
        default:
            return Color(red: 245.0 / 255.0, green: 246.0 / 255.0, blue: 241.0 / 255.0)
        }
    }
}
