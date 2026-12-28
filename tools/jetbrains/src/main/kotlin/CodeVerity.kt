// CodeVerity in the IDEs of JetBrains: checks the open file and underlines what it finds.
package codeverity

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.intellij.credentialStore.CredentialAttributes
import com.intellij.credentialStore.generateServiceName
import com.intellij.ide.passwordSafe.PasswordSafe
import com.intellij.ide.util.PropertiesComponent
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.editor.markup.EffectType
import com.intellij.openapi.editor.markup.HighlighterLayer
import com.intellij.openapi.editor.markup.HighlighterTargetArea
import com.intellij.openapi.editor.markup.RangeHighlighter
import com.intellij.openapi.editor.markup.TextAttributes
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.util.Key
import com.intellij.openapi.util.text.StringUtil
import com.intellij.ui.JBColor
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration

private const val SERVER = "codeverity.server"
private val KEY = CredentialAttributes(generateServiceName("CodeVerity", "key"))
private val MARKS = Key.create<List<RangeHighlighter>>("codeverity.marks")
private val http: HttpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(20)).build()

private class Problem(message: String) : Exception(message)

private fun say(project: Project?, text: String, type: NotificationType = NotificationType.INFORMATION) =
    NotificationGroupManager.getInstance().getNotificationGroup("CodeVerity").createNotification(StringUtil.escapeXmlEntities(text), type).notify(project)

// The key must not travel in the open.
private fun checkedServer(text: String): String {
    val uri = try { URI(text.trim().trimEnd('/')) } catch (_: Exception) { throw Problem("That is not an address") }
    if (uri.scheme != "https" && !(uri.scheme == "http" && uri.host in setOf("localhost", "127.0.0.1"))) throw Problem("The address must start with https://")
    return "${uri.scheme}://${uri.authority}"
}

private fun ask(server: String, key: String, path: String, body: Any? = null): JsonObject {
    val request = HttpRequest.newBuilder(URI("$server/api/v1/reviews$path")).timeout(Duration.ofSeconds(60))
        .header("authorization", "Bearer $key").header("content-type", "application/json")
        .apply { if (body == null) GET() else POST(HttpRequest.BodyPublishers.ofString(Gson().toJson(body))) }.build()
    val answer = try { http.send(request, HttpResponse.BodyHandlers.ofString()) } catch (_: IOException) { throw Problem("The CodeVerity server at $server could not be reached") }
    val data = try { JsonParser.parseString(answer.body()).asJsonObject } catch (_: RuntimeException) { throw Problem("The CodeVerity server answered ${answer.statusCode()}") }
    if (answer.statusCode() >= 300) throw Problem(data.getAsJsonObject("error")?.get("message")?.asString ?: "The CodeVerity server answered ${answer.statusCode()}")
    return data
}

private fun inBackground(project: Project, title: String, work: (ProgressIndicator) -> Unit) = object : Task.Backgroundable(project, title, true) {
    override fun run(indicator: ProgressIndicator) {
        try { work(indicator) } catch (e: Problem) { say(project, e.message!!, NotificationType.ERROR) }
    }
}.queue()

class SignIn : AnAction() {
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val before = PropertiesComponent.getInstance().getValue(SERVER, "http://localhost:8810")
        val typed = Messages.showInputDialog(project, "Address of the CodeVerity server", "CodeVerity", null, before, null) ?: return
        val key = Messages.showPasswordDialog(project, "Your key, from Settings, Connections", "CodeVerity", null)?.trim().orEmpty()
        if (key.isEmpty()) return
        inBackground(project, "Signing in to CodeVerity") {
            val server = checkedServer(typed)
            ask(server, key, "")
            PropertiesComponent.getInstance().setValue(SERVER, server)
            PasswordSafe.instance.setPassword(KEY, key)
            say(project, "Signed in to CodeVerity")
        }
    }
}

class CheckFile : AnAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabled = e.getData(CommonDataKeys.EDITOR) != null && e.getData(CommonDataKeys.VIRTUAL_FILE) != null }

    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val editor = e.getData(CommonDataKeys.EDITOR) ?: return
        val file = e.getData(CommonDataKeys.VIRTUAL_FILE) ?: return
        val code = editor.document.text
        inBackground(project, "CodeVerity is checking") { indicator ->
            val key = PasswordSafe.instance.getPassword(KEY) ?: throw Problem("Sign in first: Tools, CodeVerity, Sign In with a Key")
            val server = checkedServer(PropertiesComponent.getInstance().getValue(SERVER, "http://localhost:8810"))
            val sent = mapOf("projectName" to project.name.take(120), "ai" to false, "private" to true, "files" to listOf(mapOf("fileName" to file.name, "content" to code)))
            val id = ask(server, key, "", sent)["id"].asString
            var review: JsonObject
            val until = System.currentTimeMillis() + 180_000
            do {
                indicator.checkCanceled()
                if (System.currentTimeMillis() > until) throw Problem("The check takes too long. Look at it later in CodeVerity.")
                Thread.sleep(1500)
                review = ask(server, key, "/$id").getAsJsonObject("review")
            } while (review["status"].asString in setOf("queued", "running"))
            if (review["status"].asString == "failed") throw Problem("The check failed on the server")
            ApplicationManager.getApplication().invokeLater {
                if (editor.isDisposed) return@invokeLater
                val shown = show(editor, review)
                say(project, "${file.name}: ${review["score"].asInt} out of 100, $shown ${if (shown == 1) "problem" else "problems"}")
            }
        }
    }

    private fun show(editor: Editor, review: JsonObject): Int {
        editor.getUserData(MARKS)?.forEach { editor.markupModel.removeHighlighter(it) }
        val document = editor.document
        val marks = review.getAsJsonArray("findings").map { it.asJsonObject }.mapNotNull { f ->
            val line = (if (f["line"].isJsonNull) 1 else f["line"].asInt) - 1
            if (line !in 0 until document.lineCount) return@mapNotNull null
            val serious = f["severity"].asString in setOf("critical", "high")
            val colour = if (serious) JBColor.RED else JBColor.ORANGE
            val style = TextAttributes(null, null, colour, EffectType.WAVE_UNDERSCORE, 0)
            editor.markupModel.addRangeHighlighter(document.getLineStartOffset(line), document.getLineEndOffset(line), HighlighterLayer.WARNING, style, HighlighterTargetArea.EXACT_RANGE).apply {
                errorStripeTooltip = StringUtil.escapeXmlEntities("${f["issue"].asString}\n${f["suggestedFix"].asString}")
                setErrorStripeMarkColor(colour)
            }
        }
        editor.putUserData(MARKS, marks)
        return marks.size
    }
}
