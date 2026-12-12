import UIKit

@MainActor
func shareSheet(item: Any, title: String, host: UIViewController, completion: @escaping (Bool, Error?) -> Void) -> UIActivityViewController {
  let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
  sheet.setValue(title, forKey: "subject")
  if let popover = sheet.popoverPresentationController {
    popover.sourceView = host.view
    popover.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
    popover.permittedArrowDirections = []
  }
  sheet.completionWithItemsHandler = { _, completed, _, error in completion(completed, error) }
  return sheet
}
