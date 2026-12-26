// Names that matter when input is followed: where it comes in, what hands it on, and what makes it harmless.
import { SQL, SQL_CASE } from '../text/reading.js';

export const FORMATS = /(?:^|\.)(?:Sprintf|format|Format|sprintf|formatted|AppendFormat|Fprintf)\(\)$/;
export const looksLikeQuery = (text) => SQL.test(text) && SQL_CASE.test(text);
// The start of an address that leaves the server open: nothing yet, or only "https://".
export const isOpenStart = (text) => /^\s*(?:https?:\/\/)?$/i.test(text);

// java.net.URLDecoder.decode() → URLDecoder.decode()
export const shortPath = (path, lang) => (lang === 'java' || lang === 'kotlin' ? path.replace(/^(new )?(?:[a-z]\w*\.)+(?=[A-Z]\w*(?:\.|\())/, '$1') : path);

// What a value can be used for. A value that is safe in a page may still do harm in a query.
export const USES = ['sql', 'shell', 'file', 'html', 'url', 'link', 'code', 'data', 'log', 'search'];

const REQUEST = '(?:this\\.)?(?:\\w*[rR]equest|req|httpReq)(?:\\(\\))?';
// Tested against the names of a value: "request.getParameter()". The longest match counts.
export const SOURCES = {
  java: [
    new RegExp(`^${REQUEST}\\.(?:getParameter(?:Values|Map|Names)?|getHeaders?|getHeaderNames|getQueryString|getPathInfo|getRequestURI|getRequestURL|getCookies|getReader|getInputStream|getParts?|getFiles?|getFileMap|queryParams(?:Values|OrDefault)?|queryMap|params|body|bodyAsBytes|headers|cookies?|splat|getParam|getFormAttribute|header|uri|url)\\(\\)`),
    /^(?:ctx|context|rc|routingContext)\.(?:queryParam(?:s|AsClass|Map)?|formParam(?:s|Map)?|pathParam(?:AsClass|Map)?|body(?:AsClass|AsBytes)?|header|cookie|uploadedFiles?|getBodyAs\w+|getBody)\(\)/,
    /^(?:ctx|context|rc|routingContext)\.request\(\)\.(?:getParam|getHeader|getFormAttribute)\(\)/,
    /^\w+(?:\(\))?\.(?:getOriginalFilename|getSubmittedFileName)\(\)/,
  ],
  kotlin: [/^call\.(?:parameters(?:\[\]|\.get\(\))?|receive\w*\(\)|request\.(?:queryParameters|headers|cookies|rawQueryParameters)(?:\[\]|\.get\(\))?|request\.(?:queryString|header|uri)(?:\(\))?)/, /^\w+\.originalFil(?:ename|eName)\b/],
  csharp: [
    /^(?:this\.)?(?:\w*[cC]ontext\.|Current\.)*Request(?:\[\]|\.(?:Query|Form|QueryString|Params|Cookies|Headers|RouteValues|ServerVariables|Files)(?:\.(?:Get|GetValues|TryGetValue)\(\)|\[\])?|\.(?:Path|RawUrl|Url|UrlReferrer|UserAgent|Body|InputStream|PathInfo|Unvalidated)\b|\.(?:ReadFormAsync|ReadFromJsonAsync|GetDisplayUrl|GetEncodedUrl)\(\))/,
    /^(?:\w+\.)?RouteData\.Values\[\]/,
    /^\w+\.(?:PostedFile\.)?FileName\b/,
  ],
  go: [
    /^(?!resp\w*\b|res\b|rsp\b|response\b|w\b)\w+(?:\.Request(?:\(\))?)?\.(?:FormValue|PostFormValue|PathValue|FormFile|Cookies?|Referer|UserAgent|MultipartReader)\(\)/,
    /^(?!resp\w*\b|res\b|rsp\b|response\b|w\b)\w+(?:\.Request(?:\(\))?)?\.(?:URL\.Query\(\)(?:\.Get\(\)|\[\])?|URL\.(?:Path|RawQuery|RawPath|Fragment)\b|URL\.String\(\)|RequestURI\b|Header(?:\.Get\(\)|\.Values\(\)|\[\])|(?:Post)?Form(?:\.Get\(\)|\[\])|MultipartForm\.(?:Value|File)\[\]|Body\b(?!\.))/,
    /^(?:mux\.Vars\(\)|chi\.URLParam\(\)|httprouter\.ParamsFromContext\(\)|ps\.ByName\(\)|params\.ByName\(\))(?:\[\]|\.ByName\(\))?/,
  ],
  ruby: [/^params(?:\[\]|\.(?:require|permit|fetch|dig|to_unsafe_h|to_h|slice|values|except|merge|expect)(?:\(\))?)*/, /^request\.(?:headers\[\]|env\[\]|cookies\[\]|params\[\]|(?:query_string|raw_post|body|fullpath|original_url|url|path|referer|referrer|user_agent|query_parameters|request_parameters|GET|POST|host)\b)/, /^cookies\[\]/, /^env\[\]/],
};
// gin, echo, fiber, iris and beego: only when the file loads one of them.
export const GO_FRAMEWORK = /gin-gonic\/gin|labstack\/echo|gofiber\/fiber|kataras\/iris|beego|gobuffalo\/buffalo|revel\/revel/;
export const GO_CONTEXT = /^(?:c|ctx|gc|ec|context|this|self)\.(?:Query|DefaultQuery|QueryArray|QueryMap|GetQuery|Params?|PostForm|DefaultPostForm|GetPostForm|PostFormArray|PostFormMap|FormValue|QueryParams?|QueryString|URLParam|GetHeader|GetRawData|Cookies?|FormFile|MultipartForm|Body|BodyRaw|GetString|OriginalURL)\(\)/;

// Notes in front of a parameter that say it comes from the request.
export const REQUEST_NOTE = /^(RequestParam|PathVariable|RequestHeader|CookieValue|RequestBody|ModelAttribute|RequestPart|MatrixVariable|QueryParam|PathParam|FormParam|HeaderParam|CookieParam|MatrixParam|BeanParam|FormDataParam|QueryValue|Body|Part|Header|FromQuery|FromBody|FromRoute|FromForm|FromHeader|FromUri|Param|RestPath|RestQuery|RestForm|RestHeader|MultipartForm)$/;

// What comes back from a database is not what was asked with: statement.setString(1, name); statement.executeQuery()
const DATABASE = /\.(?:execute(?:Query|Update|LargeUpdate|Batch)|getResultSet|getGeneratedKeys|getResultList|getResultStream|getSingleResult|uniqueResult|queryFor\w+|rawQuery|Execute(?:Reader|Scalar|NonQuery|XmlReader|Dataset|DataTable|DataRow)\w*)\(\)/;
// Calls that give a number, a yes or no, or something else that input cannot shape.
const HARMLESS = /(?:^|\.)(?:length|size|count|isEmpty|isBlank|isNotBlank|isNotEmpty|isNullOrEmpty|IsNullOrEmpty|IsNullOrWhiteSpace|equals|equalsIgnoreCase|Equals|contentEquals|contains|containsKey|containsIgnoreCase|Contains|ContainsKey|ContainsAny|startsWith|endsWith|StartsWith|EndsWith|HasPrefix|HasSuffix|EqualFold|matches|IsMatch|MatchString|compareTo|CompareTo|hashCode|GetHashCode|indexOf|IndexOf|lastIndexOf|LastIndexOf|Index|Count|Any|All|toInt|toLong|toShort|toByte|toIntOrNull|toLongOrNull|toDouble|toDoubleOrNull|toFloat|toBoolean|toUUID|toBigDecimal|intValue|longValue|Atoi|ParseInt|ParseFloat|ParseBool|ParseUint|to_i|to_f|to_d|to_r|to_c|to_date|to_time|to_datetime|to_bool|empty\?|nil\?|present\?|blank\?|any\?|include\?|match\?|is_a\?|key\?|has_key\?|exists\?|valid\?|start_with\?|end_with\?|zero\?|positive\?|hexdigest|digest|authenticate|valid_encoding\?|getSize|getContentType|content_type|exists|isDirectory|isFile|Exists|len|cap)\(?\)?$|(?:^|\.)(?:Integer|Long|Short|Byte|Double|Float|Boolean|UUID|BigDecimal|BigInteger|LocalDate|LocalDateTime|Instant|Enum|DateTime|DateTimeOffset|Guid|int|long|short|byte|decimal|double|float|bool|Int32|Int64|uuid|time|Time|Date|Float|Rational)\.(?:parse\w*|valueOf|fromString|Parse\w*|TryParse\w*|MustParse|FromString|iso8601|strptime)\(\)$|^(?:Integer|Float|Rational|int(?:8|16|32|64)?|uint(?:8|16|32|64)?|float(?:32|64)|bool)\(\)$|(?:^|\.)(?:Length|Count|size|length|HasValue|Ticks)$|^(?:Convert\.ToInt\w*|Convert\.ToBoolean|Convert\.ToDecimal|Convert\.ToDouble|strconv\.(?:Atoi|Parse\w+))\(\)$|(?:^|\.)(?:md5|sha1|sha256|sha512|\w+Hex)\(\)$/;
export const isHarmless = (path) => HARMLESS.test(path) || DATABASE.test(path);

// Library calls whose result still holds what was put in.
export const PASS = {
  java: /^(?:String\.(?:format|valueOf|join|copyValueOf)|Objects\.(?:requireNonNull\w*|toString)|Optional\.(?:of|ofNullable)|Arrays\.(?:asList|stream|toString|copyOf\w*)|(?:List|Set|Map|Stream)\.of|Paths\.get|Path\.of|URI\.create|(?:\w+\.)?URLDecoder\.decode|UriUtils\.decode|Base64\.\w+\(\)\.decode|Base64\.decode\w*|new [\w.]+|IOUtils\.\w+|StreamUtils\.\w+|CharStreams\.toString|StringUtils\.(?:trim\w*|join|replace\w*|lowerCase|upperCase|capitalize|default\w*|strip\w*|substring\w*|cleanPath|remove\w*)|\w*[mM]apper(?:\(\))?\.(?:readValue|readTree|convertValue)|\w*[gG]son(?:\(\))?\.fromJson|JSON\.parse\w*|MessageFormat\.format|FilenameUtils\.(?:concat|normalize\w*)|SerializationUtils\.\w+)\(\)$/,
  kotlin: /^(?:String\.format|listOf\w*|setOf|mapOf|arrayOf|mutable\w+Of|buildString|requireNotNull|checkNotNull|Json\.\w*[dD]ecode\w*|Paths\.get|Path\.of|Path|URI\.create|URLDecoder\.decode|Base64\.\w+\(\)\.decode|[A-Z]\w*)\(\)$/,
  csharp: /^(?:(?:System\.)?[sS]tring\.(?:Format|Concat|Join|Copy)|(?:System\.)?Convert\.(?:ToString|FromBase64String)|(?:System\.IO\.)?Path\.(?:Combine|Join|GetFullPath|ChangeExtension)|(?:HttpContext\.Current\.)?Server\.(?:MapPath|UrlDecode|HtmlDecode)|(?:HttpUtility|WebUtility)\.\w+Decode|Uri\.UnescapeDataString|(?:System\.Text\.)?Encoding\.\w+\.Get(?:String|Bytes|Chars)|new [\w.]+|JsonConvert\.DeserializeObject|JsonSerializer\.Deserialize\w*|FormattableStringFactory\.Create|\w*[mM]apper\.Map)\(\)$/,
  go: /^(?:fmt\.(?:Sprint\w*|Errorf|Append\w*)|strings\.\w+|bytes\.\w+|(?:path|filepath)\.(?:Join|Clean|FromSlash|Abs)|url\.(?:Parse|QueryUnescape|PathUnescape|ParseRequestURI)|string|byte|rune|append|new [\w.]+|(?:io|ioutil)\.(?:ReadAll|LimitReader|NopCloser)|http\.MaxBytesReader|bufio\.\w+|json\.(?:NewDecoder|Marshal\w*)|template\.(?:HTML|JS|URL|CSS|HTMLAttr)|html\.UnescapeString|base64\.\w+\.DecodeString|hex\.DecodeString)\(\)$/,
  ruby: /^(?:String|Array|Hash|Pathname|URI|Integer\b(?!)|File\.(?:join|expand_path)|Rails\.root\.join|Rails\.public_path\.join|CGI::?\.?unescape\w*|CGI\.unescape\w*|URI\.(?:parse|decode\w*|unescape|join)|Base64\.\w*decode\w*|JSON\.(?:parse|load)|format|sprintf|raw|OpenStruct\.new|[A-Z]\w*(?:\.[A-Z]\w*)*\.new)\(\)$/,
};

// Base64 and hex are only letters and numbers. They do no harm until somebody turns them back into the text.
const PACKERS = '(?:^|[. ])(?:Base64(?:Utils)?|BaseEncoding|Hex|HexFormat|DatatypeConverter|BASE64(?:En|De)coder|Convert|base64|hex|Digest)(?:\\(\\))?\\.(?:\\w+(?:\\(\\))?\\.)*';
export const PACKS = new RegExp(`${PACKERS}(?:\\w*[eE]ncode\\w*|print\\w*|formatHex|To(?:Base64|Hex)\\w*)\\(\\)$`);
export const UNPACKS = new RegExp(`${PACKERS}(?:\\w*[dD]ecode\\w*|parse\\w*|From(?:Base64|Hex)\\w*)\\(\\)$`);

// What makes a value harmless for one use.
export const CLEANS = {
  sql: /(?:^|\.)(?:escapeSql|encodeForSQL|QuoteLiteral|QuoteIdentifier|quoteIdentifier|quote|quote_string|quote_column_name|quote_table_name|sanitize_sql\w*|sanitize|escape_string|MySqlHelper\.EscapeString)\(\)$/,
  shell: /(?:^|\.)(?:escape|shellescape|escapeXSI|Quote|shellwords\.\w+)(?:\(\))?$/,
  file: /(?:^|\.)(?:getFileName|getName|GetFileName|GetFileNameWithoutExtension|GetExtension|getExtension|getBaseName|Base|Ext|basename|extname|sanitize_filename|secure_filename|parameterize|sanitized|encode|QueryEscape|PathEscape|EscapeDataString|nameWithoutExtension|name)(?:\(\))?$/,
  html: /(?:^|\.)(?:htmlEscape\w*|escapeHtml\w*|escapeXml\w*|escapeEcmaScript|forHtml\w*|forJavaScript\w*|forUri\w*|encodeForHTML\w*|encodeForJavaScript|HtmlEncode|HtmlAttributeEncode|JavaScriptStringEncode|UrlEncode|EscapeString|HTMLEscapeString|HTMLEscaper|QueryEscape|PathEscape|EscapeDataString|URLEncoder\.encode|clean|sanitize\w*|Sanitize\w*|h|html_escape|escapeHTML|escape_once|strip_tags|to_json|escape_javascript|json_escape|escape|escapeHTML|toHtmlEscaped|GetSafeHtml\w*|Encode)\(\)$/,
  url: /(?:^|\.)(?:url_for|url_from|encode|QueryEscape|PathEscape|EscapeDataString|UrlEncode|escape|Action|RouteUrl|EscapedPath|getPath|path|AbsolutePath|LocalPath)(?:\(\))?$/,
  link: /(?:^|\.)(?:encode|QueryEscape|PathEscape|EscapeDataString|UrlEncode|escape)(?:\(\))?$/,
  code: /(?!)/,
  data: /(?!)/,
  log: /(?!)/,
  search: /(?:^|\.)\w*(?:encodeForLDAP|encodeForDN|encodeForXPath|(?:[eE]scape|[eE]ncode|[qQ]uote)_?(?:LDAP|Ldap|ldap|XPath|Xpath|xpath|Filter|filter|SearchFilter)\w*|(?:ldap|Ldap|LDAP|xpath|Xpath|XPath|filter|Filter)\w*(?:[eE]scape|[eE]ncode)\w*)\(\)$/, // Directories (LDAP) and XML files (XPath)
};
// These change a few signs for one use. For every other use, the value is as it was.
export const HANDS_ON = /(?:^|\.)(?:(?:html)?[eE]scape(?:Html|HTML|Xml|XML|Json|Java|Ecma|LDAP|Ldap|XPath|Filter|Sql|SQL)?\w*|encodeFor\w+|for(?:Html|Xml|JavaScript|CssString)\w*|(?:Html|HtmlAttribute|JavaScriptString|Ldap\w*|Xml\w*)Encode|HTMLEscape\w*|Escape(?:String|Filter)|h|html_escape)\(\)$/;
export const cleansFor = (path) => USES.filter((use) => CLEANS[use].test(path));

// Ordinary names of library methods. A call like this only counts as the app's own when it is clear whose it is.
export const COMMON = /^(get|set|add|put|remove|delete|find|save|update|insert|execute|exec|query|run|start|stop|open|close|read|write|print|println|printf|format|parse|toString|String|equals|append|create|build|send|call|apply|accept|test|map|filter|of|from|with|copy|load|init|process|handle|invoke|next|size|contains|replace|split|join|trim|Get|Set|Add|Put|Remove|Delete|Find|Save|Update|Insert|Execute|Exec|Query|Run|Start|Stop|Open|Close|Read|Write|Print|Format|Parse|ToString|Append|Create|Build|Send|Next|Scan|Error|Do|Copy|Load|Init|New|Handle|new|all|where|first|last|each|select|order|to_s|to_h|to_json|render|name|id|value|index|show|edit|destroy)$/;
