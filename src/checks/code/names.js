// Names that matter when input is followed: where it comes in, what hands it on, and what makes it harmless.
import { SQL, SQL_CASE } from '../text/reading.js';

export const FORMATS = /(?:^|\.)(?:Sprintf|format|Format|sprintf|formatted|AppendFormat|Fprintf)\(\)$/;
export const looksLikeQuery = (text) => SQL.test(text) && SQL_CASE.test(text);
// The start of an address that leaves the server open: nothing yet, or only "https://".
export const isOpenStart = (text) => /^\s*(?:https?:\/\/)?$/i.test(text);

// java.net.URLDecoder.decode() → URLDecoder.decode()
export const shortPath = (path, lang) => (lang === 'java' || lang === 'kotlin' ? path.replace(/^(new )?(?:[a-z]\w*\.)+(?=[A-Z]\w*(?:\.|\())/, '$1') : path);

// What a value can be used for. A value that is safe in a page may still do harm in a query.
// quoted: between quotes, because it holds none itself. doubled: between quotes in a query, because every quote in it is written twice.
export const USES = ['sql', 'shell', 'file', 'html', 'url', 'link', 'code', 'data', 'log', 'search', 'quoted', 'doubled'];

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
  python: [
    /^(?:self\.|flask\.|bottle\.|cherrypy\.|info\.context\.|web\.)?_?(?:request|req)\.(?:(?:args|form|forms|values|json|data|files|cookies|headers|GET|POST|COOKIES|FILES|META|query|params|query_params|path_params|match_info|matchdict|json_body)\b(?:\[\]|\.(?:get|getlist|get_list|getall|getone|pop|to_dict|decode)\(\))?|(?:get_json|get_data|json|form|body|post|text|read|getvalue|param|get_param|get_header|get_cookie|get_media|stream|get_argument)\(\)(?:\[\]|\.get\(\))?|(?:body|stream|url|full_path|query_string|user_agent|referrer|raw_body|rel_url|path_qs|environ)\b(?:\[\]|\.get\(\))?)/,
    /^info\.context\.(?:GET|POST|COOKIES|FILES|headers|body)\b(?:\[\]|\.get\(\))?/,
    /^self\.(?:get_(?:query_|body_|secure_)?arguments?|get_cookie)\(\)/, // Tornado
    /^self\.path_args\b(?:\[\])?/,
    /^(?:\w+\.)*(?:cleaned_data|validated_data)\b(?:\[\]|\.(?:get|pop)\(\))?/, // A form of Django. See python-forms.js.
    /^(?:self\.)?\w*[fF]orm\.(?:\w+\.)?data\b(?:\[\]|\.get\(\))?/, // WTForms: form.name.data
  ],
  ruby: [/^params(?:\[\]|\.(?:require|permit|fetch|dig|to_unsafe_h|to_h|slice|values|except|merge|expect)(?:\(\))?)*/, /^request\.(?:headers\[\]|env\[\]|cookies\[\]|params\[\]|(?:query_string|raw_post|body|fullpath|original_url|url|path|referer|referrer|user_agent|query_parameters|request_parameters|GET|POST|host)\b)/, /^cookies\[\]/, /^env\[\]/],
};
// Python's own web server: only in a class that answers its requests.
export const PYTHON_SERVER = /^self\.(?:(?:path|requestline)\b|headers\b(?:\[\]|\.(?:get|get_all|getheader)\(\))?|rfile\.(?:read1?|readlines?)\(\))/;
// gin, echo, fiber, iris and beego: only when the file loads one of them.
export const GO_FRAMEWORK = /gin-gonic\/gin|labstack\/echo|gofiber\/fiber|kataras\/iris|beego|gobuffalo\/buffalo|revel\/revel/;
export const GO_CONTEXT = /^(?:c|ctx|gc|ec|context|this|self)\.(?:Query|DefaultQuery|QueryArray|QueryMap|GetQuery|Params?|PostForm|DefaultPostForm|GetPostForm|PostFormArray|PostFormMap|FormValue|QueryParams?|QueryString|URLParam|GetHeader|GetRawData|Cookies?|FormFile|MultipartForm|Body|BodyRaw|GetString|OriginalURL)\(\)/;

// Notes in front of a parameter that say it comes from the request.
export const REQUEST_NOTE = /^(RequestParam|PathVariable|RequestHeader|CookieValue|RequestBody|ModelAttribute|RequestPart|MatrixVariable|QueryParam|PathParam|FormParam|HeaderParam|CookieParam|MatrixParam|BeanParam|FormDataParam|QueryValue|Body|Part|Header|FromQuery|FromBody|FromRoute|FromForm|FromHeader|FromUri|Param|RestPath|RestQuery|RestForm|RestHeader|MultipartForm)$/;

// What comes back from a database is not what was asked with: statement.setString(1, name); statement.executeQuery()
const DATABASE = /\.(?:execute(?:Query|Update|LargeUpdate|Batch)|getResultSet|getGeneratedKeys|getResultList|getResultStream|getSingleResult|uniqueResult|queryFor\w+|rawQuery|Execute(?:Reader|Scalar|NonQuery|XmlReader|Dataset|DataTable|DataRow)\w*)\(\)/;
// Calls that give a number, a yes or no, or something else that input cannot shape.
const HARMLESS = /(?:^|\.)(?:length|size|count|isEmpty|isBlank|isNotBlank|isNotEmpty|isNullOrEmpty|IsNullOrEmpty|IsNullOrWhiteSpace|equals|equalsIgnoreCase|Equals|contentEquals|contains|containsKey|containsIgnoreCase|Contains|ContainsKey|ContainsAny|startsWith|endsWith|StartsWith|EndsWith|HasPrefix|HasSuffix|EqualFold|matches|IsMatch|MatchString|compareTo|CompareTo|hashCode|GetHashCode|indexOf|IndexOf|lastIndexOf|LastIndexOf|Index|Count|Any|All|toInt|toLong|toShort|toByte|toIntOrNull|toLongOrNull|toDouble|toDoubleOrNull|toFloat|toBoolean|toUUID|toBigDecimal|intValue|longValue|Atoi|ParseInt|ParseFloat|ParseBool|ParseUint|to_i|to_f|to_d|to_r|to_c|to_date|to_time|to_datetime|to_bool|empty\?|nil\?|present\?|blank\?|any\?|include\?|match\?|is_a\?|key\?|has_key\?|exists\?|valid\?|start_with\?|end_with\?|zero\?|positive\?|hexdigest|digest|authenticate|valid_encoding\?|getSize|getContentType|content_type|exists|isDirectory|isFile|Exists|len|cap)\(?\)?$|(?:^|\.)(?:Integer|Long|Short|Byte|Double|Float|Boolean|UUID|BigDecimal|BigInteger|LocalDate|LocalDateTime|Instant|Enum|DateTime|DateTimeOffset|Guid|int|long|short|byte|decimal|double|float|bool|Int32|Int64|uuid|time|Time|Date|Float|Rational)\.(?:parse\w*|valueOf|fromString|Parse\w*|TryParse\w*|MustParse|FromString|iso8601|strptime)\(\)$|^(?:Integer|Float|Rational|int(?:8|16|32|64)?|uint(?:8|16|32|64)?|float(?:32|64)|bool)\(\)$|(?:^|\.)(?:Length|Count|size|length|HasValue|Ticks)$|\.(?:errors|class)$|^(?:Convert\.ToInt\w*|Convert\.ToBoolean|Convert\.ToDecimal|Convert\.ToDouble|strconv\.(?:Atoi|Parse\w+))\(\)$|(?:^|\.)(?:md5|sha1|sha256|sha512|\w+Hex)\(\)$/;
const HARMLESS_PYTHON = /^(?:int|float|bool|complex|len|abs|round|hash|ord|id|sum|any|all|range|isinstance|issubclass|callable|hasattr|type|open|print|input|Decimal|decimal\.Decimal|(?:uuid\.)?UUID|(?:bson\.)?ObjectId|(?:datetime\.)?(?:date|datetime|time|timedelta)(?:\.\w+)?|parse_date\w*|(?:hashlib|bcrypt|secrets|hmac|time)\.\w+|(?:generate|check)_password_hash|check_password|make_password|(?:werkzeug\.\w+\.)?secure_filename|slugify|get_valid_filename|(?:flask\.)?url_for|reverse|is_safe_url|url_has_allowed_host_and_scheme|jsonify|JsonResponse|(?:flask\.)?render_template|render|render_to_string|redirect|(?:os\.)?path\.(?:exists|isfile|isdir|getsize|getmtime|islink|isabs|splitext\(\)\[1\])|os\.(?:listdir|getenv|stat|access))\(\)$|\.(?:isdigit|isalnum|isalpha|isnumeric|isdecimal|isidentifier|isspace|islower|isupper|startswith|endswith|count|index|find|rfind|rindex|bit_length|hexdigest|digest|exists|is_file|is_dir|is_valid|is_absolute|fetchall|fetchone|fetchmany|execute\w*|objects\.\w+|filter|filter_by|save|commit|stat|fileno|tell|content_length|mimetype|content_type)(?:\(\))?$/;
export const isHarmless = (path, lang) => (lang === 'python' ? HARMLESS_PYTHON.test(path) : HARMLESS.test(path) || DATABASE.test(path));

// Library calls whose result still holds what was put in.
export const PASS = {
  java: /^(?:String\.(?:format|valueOf|join|copyValueOf)|Objects\.(?:requireNonNull\w*|toString)|Optional\.(?:of|ofNullable)|Arrays\.(?:asList|stream|toString|copyOf\w*)|(?:List|Set|Map|Stream)\.of|Paths\.get|Path\.of|URI\.create|(?:\w+\.)?URLDecoder\.decode|UriUtils\.decode|Base64\.\w+\(\)\.decode|Base64\.decode\w*|new [\w.]+|IOUtils\.\w+|StreamUtils\.\w+|CharStreams\.toString|StringUtils\.(?:trim\w*|join|replace\w*|lowerCase|upperCase|capitalize|default\w*|strip\w*|substring\w*|cleanPath|remove\w*)|\w*[mM]apper(?:\(\))?\.(?:readValue|readTree|convertValue)|\w*[gG]son(?:\(\))?\.fromJson|JSON\.parse\w*|MessageFormat\.format|FilenameUtils\.(?:concat|normalize\w*)|SerializationUtils\.\w+)\(\)$/,
  kotlin: /^(?:String\.format|listOf\w*|setOf|mapOf|arrayOf|mutable\w+Of|buildString|requireNotNull|checkNotNull|Json\.\w*[dD]ecode\w*|Paths\.get|Path\.of|Path|URI\.create|URLDecoder\.decode|Base64\.\w+\(\)\.decode|[A-Z]\w*)\(\)$/,
  csharp: /^(?:(?:System\.)?[sS]tring\.(?:Format|Concat|Join|Copy)|Regex\.Replace|(?:System\.)?Convert\.(?:ToString|FromBase64String)|(?:System\.IO\.)?Path\.(?:Combine|Join|GetFullPath|ChangeExtension)|(?:HttpContext\.Current\.)?Server\.(?:MapPath|UrlDecode|HtmlDecode)|(?:HttpUtility|WebUtility)\.\w+Decode|Uri\.UnescapeDataString|(?:System\.Text\.)?Encoding\.\w+\.Get(?:String|Bytes|Chars)|new [\w.]+|JsonConvert\.DeserializeObject|JsonSerializer\.Deserialize\w*|FormattableStringFactory\.Create|\w*[mM]apper\.Map)\(\)$/,
  go: /^(?:fmt\.(?:Sprint\w*|Errorf|Append\w*)|[\w.()]+\.ReplaceAll(?:Literal)?String|strings\.\w+|bytes\.\w+|(?:path|filepath)\.(?:Join|Clean|FromSlash|Abs)|url\.(?:Parse|QueryUnescape|PathUnescape|ParseRequestURI)|string|byte|rune|append|new [\w.]+|(?:io|ioutil)\.(?:ReadAll|LimitReader|NopCloser)|http\.MaxBytesReader|bufio\.\w+|json\.(?:NewDecoder|Marshal\w*)|template\.(?:HTML|JS|URL|CSS|HTMLAttr)|html\.UnescapeString|base64\.\w+\.DecodeString|hex\.DecodeString)\(\)$/,
  python: /^(?:str|bytes|bytearray|memoryview|repr|ascii|format|dict|list|tuple|set|frozenset|sorted|reversed|filter|map|zip|enumerate|iter|next|min|max|getattr|vars|cast|typing\.cast|(?:u?json|simplejson|orjson)\.(?:loads?|dumps?)|loads|dumps|(?:os\.)?path\.(?:join|normpath|abspath|realpath|expanduser|expandvars|dirname|split|splitext|relpath)|(?:pathlib\.)?(?:Pure)?(?:Posix|Windows)?Path|(?:urllib\.parse\.|urlparse\.|parse\.|urllib\.)?(?:unquote|unquote_plus|unquote_to_bytes|parse_qs|parse_qsl|urlparse|urlsplit|urljoin|urlunparse|urlunsplit|urldefrag)|url_unquote|url_parse|(?:io\.)?(?:StringIO|BytesIO)|ast\.literal_eval|copy\.(?:copy|deepcopy)|deepcopy|compile|(?:sqlalchemy\.|sa\.|db\.)?text|literal_column|RawSQL|(?:textwrap\.)?dedent|codecs\.(?:decode|encode)|(?:""\.|(?:\w+\.)*)join|re\.(?:sub|subn|split)|(?:string\.)?Template|(?:markupsafe\.|flask\.)?Markup|mark_safe|force_(?:str|text|bytes)|smart_(?:str|text)|to_(?:unicode|bytes|native)|itertools\.\w+|(?:functools\.)?reduce|(?:collections\.)?(?:OrderedDict|defaultdict|deque|ChainMap)|SimpleNamespace|request\.\w+|html\.unescape|unescape|shlex\.split|pickle\.dumps)\(\)$/,
  ruby: /^(?:String|Array|Hash|Pathname|URI|Integer\b(?!)|File\.(?:join|expand_path)|Rails\.root\.join|Rails\.public_path\.join|CGI::?\.?unescape\w*|CGI\.unescape\w*|URI\.(?:parse|decode\w*|unescape|join)|Base64\.\w*decode\w*|JSON\.(?:parse|load)|format|sprintf|raw|OpenStruct\.new|[A-Z]\w*(?:\.[A-Z]\w*)*\.new)\(\)$/,
};

// Base64 and hex are only letters and numbers. They do no harm until somebody turns them back into the text.
const PACKERS = '(?:^|[. ])(?:Base64(?:Utils)?|BaseEncoding|Hex|HexFormat|DatatypeConverter|BASE64(?:En|De)coder|Convert|base64|hex|Digest)(?:\\(\\))?\\.(?:\\w+(?:\\(\\))?\\.)*';
const PACKS = new RegExp(`${PACKERS}(?:\\w*[eE]ncode\\w*|print\\w*|formatHex|To(?:Base64|Hex)\\w*)\\(\\)$`);
const UNPACKS = new RegExp(`${PACKERS}(?:\\w*[dD]ecode\\w*|parse\\w*|From(?:Base64|Hex)\\w*)\\(\\)$`);
const PACKS_PYTHON = /^(?:base64\.)?(?:(?:urlsafe_|standard_)?[ab](?:16|32|64|85)encode|encodebytes)\(\)$|^(?:binascii\.)?(?:hexlify|b2a_\w+)\(\)$|\.hex\(\)$/;
const UNPACKS_PYTHON = /^(?:base64\.)?(?:(?:urlsafe_|standard_)?[ab](?:16|32|64|85)decode|decodebytes)\(\)$|^(?:binascii\.)?(?:unhexlify|a2b_\w+)\(\)$|^(?:bytes|bytearray)\.fromhex\(\)$/;
export const packs = (path, lang) => (lang === 'python' ? PACKS_PYTHON : PACKS).test(path);
export const unpacks = (path, lang) => (lang === 'python' ? UNPACKS_PYTHON : UNPACKS).test(path);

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
  quoted: /(?!)/,
  doubled: /(?!)/,
  search: /(?:^|\.)\w*(?:encodeForLDAP|encodeForDN|encodeForXPath|(?:[eE]scape|[eE]ncode|[qQ]uote)_?(?:LDAP|Ldap|ldap|XPath|Xpath|xpath|Filter|filter|SearchFilter)\w*|(?:ldap|Ldap|LDAP|xpath|Xpath|XPath|filter|Filter)\w*(?:[eE]scape|[eE]ncode)\w*)\(\)$/, // Directories (LDAP) and XML files (XPath)
};
// These change a few signs for one use. For every other use, the value is as it was.
const HANDS_ON = /(?:^|\.)(?:(?:html)?[eE]scape(?:Html|HTML|Xml|XML|Json|Java|Ecma|LDAP|Ldap|XPath|Filter|Sql|SQL)?\w*|encodeFor\w+|for(?:Html|Xml|JavaScript|CssString)\w*|(?:Html|HtmlAttribute|JavaScriptString|Ldap\w*|Xml\w*)Encode|HTMLEscape\w*|Escape(?:String|Filter)|h|html_escape)\(\)$/;
const CLEANS_PYTHON = {
  ...CLEANS,
  sql: /(?:^|\.)(?:quote|quote_plus|urlencode|quote_name|quote_ident|Identifier|Literal|mogrify|escape_string|escape_literal|escape_identifier|escape_dict)\(\)$/,
  shell: /(?:^|\.)(?:quote|quote_plus|urlencode|list2cmdline|escape_shell\w*)\(\)$/,
  file: /(?:^|\.)(?:basename|_*safe_(?:\w+_)?join|quote_plus|sanitize_filename|safe_filename|clean_filename)\(\)$|(?:^|\.)(?:Path|PurePath|PurePosixPath)\(\)\.(?:name|stem|suffix)$|^(?:io\.)?(?:BytesIO|StringIO)\(\)$/, // The last ones are files in memory.
  html: /(?:^|\.)(?:escape|quote|quote_plus|urlencode|clean|linkify|conditional_escape|force_escape|escapejs|strip_tags|format_html\w*|quoteattr|xhtml_escape|url_escape|sanitize\w*|dumps|html_safe|htmlspecialchars|cgi\.escape|render_template|render_to_string|render_block_to_string|as_(?:p|table|ul|div))\(\)$|(?:^|\.)errors$/, // form.errors is a page already.
  url: /(?:^|\.)(?:quote|quote_plus|urlencode|iri_to_uri|url_for|url_path_for|reverse|reverse_lazy|path)(?:\(\))?$/, // url_for(name) only knows the app's own pages.
  link: /(?:^|\.)(?:quote|quote_plus|urlencode)\(\)$/,
  code: /(?:^|\.)(?:literal_eval)\(\)$/,
  search: /(?:^|\.)(?:escape_filter_chars|escape_dn_chars|escape_rdn|escape_bytes|quote_plus|quote|urlencode|\w*escape\w*(?:ldap|xpath|filter)\w*|(?:ldap|xpath|filter)\w*escape\w*)\(\)$/i,
};
export const cleansFor = (path, lang) => USES.filter((use) => (lang === 'python' ? CLEANS_PYTHON : CLEANS)[use].test(path));
const HANDS_ON_PYTHON = /(?:^|\.)(?:escape|quote|quote_plus|urlencode|clean|linkify|conditional_escape|force_escape|escapejs|strip_tags|format_html\w*|quoteattr|xhtml_escape|url_escape|basename|safe_join|list2cmdline|quote_name|quote_ident|escape_\w+|\w*escape_filter\w*|literal_eval|iri_to_uri)\(\)$/;
export const handsOn = (path, lang) => (lang === 'python' ? HANDS_ON_PYTHON : HANDS_ON).test(path);

// Checks that a function can make before it uses a value.
const PATH_CHECKED = {
  java: /getCanonical|toRealPath|\.normalize\(\)|\.startsWith\(|getFileName\(\)|FilenameUtils\.getName|\.contains\(\s*"\.\."|cleanPath|isValid\w*\(/,
  csharp: /GetFullPath|GetFileName\w*\(|\.StartsWith\(|IndexOfAny|GetInvalid\w+Chars|\.Contains\(\s*"\.\."/,
  go: /(?:filepath|path)\.(?:Base|Clean|Rel|IsLocal|Abs|EvalSymlinks)\(|strings\.(?:Contains|HasPrefix)\(|fs\.ValidPath|os\.OpenRoot/,
  ruby: /basename|expand_path|start_with\?|realpath|cleanpath|include\?\(\s*['"]\.\./,
  python: /secure_filename|basename|safe_(?:\w+_)?join|get_valid_filename|\b\w*(?:inside|within|sub_?path|safe_?path|traversal|traverses)\w*\(|\.\.["'/]|is_relative_to|commonpath|commonprefix|(?:realpath|abspath|normpath|\.resolve)\([\s\S]*?(?:\.startswith\(|relative_to\(|\.parents\b|\.parent\s*[!=]=|dirname\([^\n]*\)\s*[!=]=)/,
};
PATH_CHECKED.kotlin = PATH_CHECKED.java;
const REDIRECT_CHECKED = /[iI]s_?(?:Local|Relative|Safe|Allowed|Valid|Internal|Trusted)\w*(?:Url|URL|Path|Redirect|Host|Link)\w*\(|[sS]ame_?(?:Site|Origin|Host|Domain|site|origin|host|domain)\w*\(|IsLocalUrl|LocalRedirect|getHost\(\)|\.Host\b|\.host\b|startsWith\(\s*"\/|StartsWith\(\s*"\/|HasPrefix\([^)]*"\/|start_with\?\(?\s*['"]\/|url_from|only_path|url\.Parse/;
// urlparse(next_page).netloc is a check. urlparse(self.path) only takes the server's own address apart.
const LOOKS_AT_ADDRESS = 'url(?:parse|split)\\b(?!\\(\\s*(?:self\\.path|(?:self\\.)?request\\.(?:url|path|full_path|get_full_path|build_absolute_uri|uri))\\b)';
// url_has_allowed_host_and_scheme(url), or the app's own is_safe_redirect(url)
const REDIRECT_CHECKED_PYTHON = new RegExp(`${LOOKS_AT_ADDRESS}|startswith|\\b\\w*(?:allow|safe|valid|local|relative|trusted|same)\\w*_?(?:redirect|url|uri|next|host|link|path|origin|site|domain)\\w*\\(`, 'i');
const ADDRESS_CHECKED = /[aA]llowed|ALLOWED|[wW]hitelist|WHITELIST|getHost\(\)|\.Host\b|\.host\b|isPrivate|IsPrivate|isLoopback|IsLoopback/;
const ADDRESS_CHECKED_PYTHON = new RegExp(`${LOOKS_AT_ADDRESS}|allowed|whitelist|startswith|is_private|is_loopback|is_global|\\b\\w*(?:guard|ssrf|safe|block|filter|restrict)\\w*(?:adapter|client|session|transport|resolver|connector)\\w*\\(`, 'i');
// use: "file", "url" (where visitors are sent) or "link" (an address that the server opens)
export const checkFor = (use, lang) => (use === 'file' ? PATH_CHECKED[lang] : use === 'url' ? (lang === 'python' ? REDIRECT_CHECKED_PYTHON : REDIRECT_CHECKED) : lang === 'python' ? ADDRESS_CHECKED_PYTHON : ADDRESS_CHECKED);

// Ordinary names of library methods. A call like this only counts as the app's own when it is clear whose it is.
export const COMMON = /^(get|set|add|put|remove|delete|find|save|update|insert|execute|exec|query|run|start|stop|open|close|read|write|print|println|printf|format|parse|toString|String|equals|append|create|build|send|call|apply|accept|test|map|filter|of|from|with|copy|load|init|process|handle|invoke|next|size|contains|replace|split|join|trim|Get|Set|Add|Put|Remove|Delete|Find|Save|Update|Insert|Execute|Exec|Query|Run|Start|Stop|Open|Close|Read|Write|Print|Format|Parse|ToString|Append|Create|Build|Send|Next|Scan|Error|Do|Copy|Load|Init|New|Handle|new|all|where|first|last|each|select|order|to_s|to_h|to_json|render|name|id|value|index|show|edit|destroy)$/;
