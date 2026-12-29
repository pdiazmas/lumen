import ExpoModulesCore

/// La app abre el buzón al tener permiso y lo cierra al salir de la cuenta; lo demás va solo.
public class LumenNoticesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LumenNotices")

    Function("owner") { () -> String? in NoticeStore.owner }

    Function("checkedAt") { () -> Double? in
      NoticeStore.checkedAt.map { $0.timeIntervalSince1970 * 1000 }
    }

    Function("open") { (url: String, key: String, owner: String) throws in
      try NoticeStore.open(url: url, key: key, owner: owner)
    }

    Function("close") { NoticeStore.clear() }

    Function("canPreview") { NoticeVault.group != nil }

    Function("previewKey") { () throws -> String in try NoticeVault.pushKey() }

    AsyncFunction("keepVault") { (json: String) throws in try NoticeVault.keep(json) }

    Function("dropVault") { NoticeVault.drop() }
  }
}

public class LumenNoticesSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    NoticeChecker.shared.start()
    return true
  }

  public func application(
    _ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    if !NoticeChecker.shared.resume(identifier, completion: completionHandler) { completionHandler() }
  }
}
