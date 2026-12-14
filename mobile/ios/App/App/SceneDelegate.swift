import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        // Launched by an invite link (Universal Links, PCORE-598): the bridge
        // starts on its page
        ServerSettings.pendingLink = connectionOptions.userActivities
            .first { $0.activityType == NSUserActivityTypeBrowsingWeb }?.webpageURL

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = MainViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb, let link = userActivity.webpageURL,
           let viewController = window?.rootViewController as? MainViewController {
            viewController.open(link: link)
        }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
