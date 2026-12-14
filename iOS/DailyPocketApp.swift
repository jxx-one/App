import SwiftUI

@main
struct DailyPocketApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var webViewModel = WebViewModel()

    var body: some Scene {
        WindowGroup {
            WebViewScreen(model: webViewModel)
                .background(PocketColors.surface)
                .ignoresSafeArea(.container, edges: .all)
                .preferredColorScheme(.light)
        }
        .onChange(of: scenePhase) { phase in
            guard phase == .active else { return }
            webViewModel.notifyPocketActive()
        }
    }
}

private enum PocketColors {
    static let surface = Color(red: 245.0 / 255.0, green: 246.0 / 255.0, blue: 241.0 / 255.0)
}
