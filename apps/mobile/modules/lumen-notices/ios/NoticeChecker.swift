import BackgroundTasks
import UIKit
import UserNotifications

/// Recoge los avisos con la app cerrada, sin la cuenta de desarrollador de Apple (D-293). Tres vías,
/// porque ninguna tiene plazo garantizado:
///   1. Al dejar la app, una pregunta a los pocos segundos, con el tiempo que iOS da para terminar.
///   2. Descargas programadas al dejarla: las hace iOS aunque la app esté parada, y la despierta.
///   3. La actualización en segundo plano, cuando iOS la conceda.
/// Si la app se quita del selector, iOS lo para todo hasta que se vuelve a abrir. Va siempre en el hilo
/// principal.
final class NoticeChecker: NSObject, URLSessionDownloadDelegate {
  static let shared = NoticeChecker()

  private static let refreshTask = "app.lumen.avisos"
  private static let sessionPrefix = "app.lumen.avisos."
  /// Minutos desde que se deja la app. Cada una despierta un servidor que duerme: pocas y espaciadas.
  private static let delays: [Double] = [5, 15, 30, 60, 120, 240, 420, 660]
  private static let refreshAfter: TimeInterval = 15 * 60
  private static let firstCheckAfter: TimeInterval = 20
  private static let timeout: TimeInterval = 20
  /// Lo que tarda en despertar el servidor cabe de sobra; pasado esto, ya toca la siguiente.
  private static let downloadLasts: TimeInterval = 10 * 60
  private static let maxBytes: Int64 = 4096

  private var sessions: [String: URLSession] = [:]
  private var finished: [String: () -> Void] = [:]
  private var firstCheck: DispatchWorkItem?
  private var extraTime: UIBackgroundTaskIdentifier = .invalid

  func start() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTask, using: .main) { task in
      self.refresh(task)
    }
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(leaving), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(
      self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
    center.addObserver(
      self, selector: #selector(back), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  /// iOS ha terminado una descarga y ha despertado la app para contarlo.
  func resume(_ identifier: String, completion: @escaping () -> Void) -> Bool {
    guard identifier.hasPrefix(Self.sessionPrefix) else { return false }
    finished[identifier] = completion
    _ = session(identifier)
    return true
  }

  // MARK: - Entrar y salir de la app

  /// Aún en primer plano: lo que se programa ya en segundo plano, iOS lo deja para cuando le va bien.
  @objc private func leaving() {
    guard NoticeStore.owner != nil else { return }
    NoticeStore.after = NoticeStore.iso(Date())
    guard let request = NoticeStore.request else { return }
    for (index, minutes) in Self.delays.enumerated() {
      let task = session("\(Self.sessionPrefix)\(index)").downloadTask(with: request)
      task.earliestBeginDate = Date(timeIntervalSinceNow: minutes * 60)
      task.countOfBytesClientExpectsToSend = 512
      task.countOfBytesClientExpectsToReceive = Self.maxBytes
      task.taskDescription = NoticeStore.after
      task.resume()
    }
  }

  @objc private func left() {
    guard NoticeStore.owner != nil else { return }
    scheduleRefresh()
    extraTime = UIApplication.shared.beginBackgroundTask { self.endExtraTime() }
    let check = DispatchWorkItem { self.ask { self.endExtraTime() } }
    firstCheck = check
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.firstCheckAfter, execute: check)
  }

  @objc private func back() {
    firstCheck?.cancel()
    endExtraTime()
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.refreshTask)
    // Las de esta salida ya no hacen falta. Las de una salida posterior llevan otra marca.
    let now = NoticeStore.iso(Date())
    for index in Self.delays.indices {
      session("\(Self.sessionPrefix)\(index)").getAllTasks { tasks in
        tasks.filter { ($0.taskDescription ?? "") <= now }.forEach { $0.cancel() }
      }
    }
    let center = UNUserNotificationCenter.current()
    center.removeDeliveredNotifications(
      withIdentifiers: [Self.identifier("/mensajes"), Self.identifier("/notificaciones")])
    // Los que mandó Apple tampoco hacen falta ya; los recordatorios programados se quedan.
    center.getDeliveredNotifications { delivered in
      let sent = delivered.map(\.request).filter { $0.trigger is UNPushNotificationTrigger }
      center.removeDeliveredNotifications(withIdentifiers: sent.map(\.identifier))
    }
  }

  private func endExtraTime() {
    guard extraTime != .invalid else { return }
    UIApplication.shared.endBackgroundTask(extraTime)
    extraTime = .invalid
  }

  // MARK: - Actualización en segundo plano

  private func scheduleRefresh() {
    let request = BGAppRefreshTaskRequest(identifier: Self.refreshTask)
    request.earliestBeginDate = Date(timeIntervalSinceNow: Self.refreshAfter)
    // Falla en el simulador y con la actualización en segundo plano apagada: quedan las descargas.
    try? BGTaskScheduler.shared.submit(request)
  }

  private func refresh(_ task: BGTask) {
    scheduleRefresh()
    let asking = ask { task.setTaskCompleted(success: true) }
    task.expirationHandler = { asking?.cancel() }
  }

  // MARK: - Preguntar y avisar

  @discardableResult
  private func ask(then done: @escaping () -> Void) -> URLSessionTask? {
    guard var request = NoticeStore.request else {
      done()
      return nil
    }
    request.timeoutInterval = Self.timeout
    let task = URLSession.shared.dataTask(with: request) { data, response, _ in
      DispatchQueue.main.async { self.read(data, response, then: done) }
    }
    task.resume()
    return task
  }

  private func read(_ data: Data?, _ response: URLResponse?, then done: @escaping () -> Void) {
    let status = (response as? HTTPURLResponse)?.statusCode
    // La sesión se ha cerrado o el buzón es otro: la app abrirá uno nuevo.
    if status == 404 { NoticeStore.clear() }
    guard status == 200, let data, let answer = try? JSONDecoder().decode(Answer.self, from: data)
    else { return done() }
    NoticeStore.checkedAt = Date()
    guard let notice = answer.notice, notice.at > NoticeStore.after,
      UIApplication.shared.applicationState != .active
    else { return done() }
    NoticeStore.after = notice.at
    let content = UNMutableNotificationContent()
    content.title = notice.title
    content.body = notice.body
    content.sound = .default
    content.threadIdentifier = notice.href
    // Donde `expo-notifications` busca los datos de un aviso local.
    content.userInfo = ["href": notice.href]
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(
        identifier: Self.identifier(notice.href), content: content, trigger: nil)
    ) { _ in DispatchQueue.main.async(execute: done) }
  }

  private static func identifier(_ href: String) -> String { "aviso\(href)" }

  private struct Answer: Decodable {
    struct Notice: Decodable {
      let title: String
      let body: String
      let href: String
      let at: String
    }
    let notice: Notice?
  }

  // MARK: - Descargas programadas

  /// Una sesión por descarga: iOS solo despierta la app cuando acaban todas las de la misma.
  private func session(_ identifier: String) -> URLSession {
    if let open = sessions[identifier] { return open }
    let config = URLSessionConfiguration.background(withIdentifier: identifier)
    config.isDiscretionary = false
    config.sessionSendsLaunchEvents = true
    config.timeoutIntervalForResource = (Self.delays.last ?? 0) * 60 + Self.downloadLasts
    let session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
    sessions[identifier] = session
    return session
  }

  func urlSession(
    _ session: URLSession, downloadTask: URLSessionDownloadTask,
    didFinishDownloadingTo location: URL
  ) {
    read(try? Data(contentsOf: location), downloadTask.response) {}
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    guard let identifier = session.configuration.identifier else { return }
    finished.removeValue(forKey: identifier)?()
  }
}
