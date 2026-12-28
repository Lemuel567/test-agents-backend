// Spelling mistakes in the words that visitors read. Only mistakes that are not a word in any of 16 languages are listed, so names and other languages stay out of it.
import { shortened } from './words.js';

const split = (text) => text.trim().split(/\s+/);

// With a letter missing, or with two letters that changed places, none of these is another word.
const WORDS = split(`
  accessories accommodation accomplished according accordingly accounts achievement achievements activities additional addresses adventure advertisement advertising affordable afternoon anniversary announcement announcements anonymous
  appearance application applications appointment appointments appreciate appropriate approximately architecture arrivals assistance assistant attachment attachments attendance authentication authorized automatically availability
  available beautiful beginner beginners beginning beneficial benefits birthday breakfast brochure business businesses calculate calculator calendar campaign cancellation candidate categories category celebrate certificate certificates
  certification challenge challenges character checkout children chocolate cinematography classroom clothing collaboration colleagues collection collections comfortable commercial commitment committed committee communication
  communications community comparison competition competitive complaint complete completed completely comprehensive computer conditions conference confidential confirmation congratulations connection consultant consultation contacts
  continue contributions convenience convenient cooperation corporate countries creative credentials currency currently customer customers customize customized dashboard database deadline december decoration dedicated definitely delicious
  delivered delivery department departments description descriptions designer designers destination destinations developer developers development different difficult disappointed discount discounts discover discussion distance distributed
  document documentation documents donation donations download downloads education educational effective efficient electronic electronics elementary employee employees employment encourage engineering enterprise entertainment environment
  environmental equipment especially essential establish established estimate evaluation everything excellence excellent exceptional exchange exclusive exercise exhibition existing expected expenses expensive experience experienced
  experiences expression extraordinary facebook facilities familiar favorite favorites february feedback financial following forgotten foundation frequently furniture generation government graduation graphics guarantee guaranteed
  guidelines handmade happiness headphones healthcare highlights homepage hospital household hundreds identification immediate immediately important impossible improvement incredible independent individual industries industry information
  ingredients initiative innovation innovative inspiration instagram installation institute instructions instructor insurance integration interested interesting international interview introduction inventory investment invitation
  jewellery keyboard knowledge laboratory language languages leadership learning lifestyle literature location locations maintain maintenance management manufacturer marketing measurement medicine membership memberships messages necessary
  neighborhood newsletter nutrition occasion occasions occurred official operations opportunities opportunity optional ordinary organization organizations original overview packages participants participate particular partners partnership
  password passwords payments performance permanent permission permissions personal personalized photographer photography physical placeholder planning platform possible potential practical preferences preferred preparation presentation
  previous privilege procedure processing production products profession professional professionals programming programs progress projects promotion promotions properties property protection providers providing publication purchase
  purchased qualified quantity question questions realistic received receiving recommend recommendation recommendations recommended recruitment reference references refrigerator register registered registration relationship relationships
  relevant reliable remaining remember reminder repository representative requests required requirement requirements research reservation reservations residential resolution resources response responsibilities responsibility responsible
  restaurant restaurants restrictions retrieve returning satisfaction satisfied schedule scheduled schedules scholarship scientific secondary secretary security selection separate september services settings shipping shopping signature
  significant situation smartphone solutions something sometimes specialist specialists specialized specials specific specifications stationery statistics strategies strategy strength structure students submission submitted subscribe
  subscribed subscriber subscribers subscription subscriptions substitute successful successfully suggestion suggestions sunglasses supervisor supplier suppliers supported surprise sustainable sweatshirt technical technician technique
  techniques technologies technology telephone temperature template temporary terminal testimonial testimonials themselves therefore thousands throughout together tomorrow tournament traditional transaction transactions transfer
  transferred transformation translation transparent transportation travelling treatment trending trousers tutorial tutorials ultimate understand understanding unfortunately university unlimited unsubscribe upcoming username vaccination
  valuable vegetables vegetarian vehicles verification visitors volunteer volunteers warehouse warranty whatever wholesale wireless wishlist withdraw withdrawal wonderful workshop workshops
`);

// The right word, and how people often write it instead
const OFTEN = split(`
  accommodations:accomodations account:acount,accout address:adress analytics:analitics,anlytics,analystics archive:archeive available:avalible,availible,avaible beautiful:beautifull business:bussiness,bussines calendar:calender,calander
  cancel:cancle cancelled:cancled categories:catagories category:catagory,catergory,categary coming:comming confirm:confrim contact:contct,conatct,cantact copyright:copywright,copyrigth customer:custumer,coustomer customers:custumers
  definitely:definately,definetly delivery:delivary description:discription developer:developper development:developement email:emial excellent:excellant exercise:excercise,exersise experience:experiance,expirience,expierence
  facility:faciltiy favourites:favourties finally:finaly forward:foward friend:freind friends:freinds fulfill:fullfill gallery:gallary,galery grammar:grammer guarantee:guarentee happened:happend height:heigth independent:independant
  invalid:invaild logged:loged jewellery:jewellary jewelry:jewelery,jewlery,jewerly language:languege latest:lastest,lattest length:lenght library:libary maintenance:maintainance,maintenence management:managament message:messege,mesage
  messages:messeges misspelled:mispelled necessary:neccessary,neccesary noticeable:noticable notification:notfication,notifcation notifications:notfications,notifcations occasion:occassion occasions:occassions occurrence:occurence
  opportunities:oppurtunities opportunity:oppurtunity,oppertunity payment:paymet permanent:permanant policy:polcy,plicy popular:pupular,poular possession:posession privacy:privay privilege:privelege,priviledge product:prodcut,proudct
  professional:proffesional,proffessional publicly:publically quality:quailty,qaulity,qualtiy quantity:quantitiy receipt:reciept,recipt receipts:reciepts receive:recieve,recive recommend:reccomend,reccommend recommended:reccomended
  referred:refered registration:registeration relevant:relevent restaurant:restaraunt,restaurent restaurants:restaurents review:reveiw reviews:reveiws rights:rigths search:seach,serach,searh separate:seperate separated:seperated
  separately:seperately services:servises shipment:shippment similar:similiar sincerely:sincerly strength:strenght submit:sumbit,submitt success:sucess successful:succesfull,successfull,sucessfull successfully:succesfuly their:thier
  threshold:threshhold tomorrow:tommorow,tommorrow tongue:tounge truly:truely tuition:tution until:untill useful:usefull vegetarian:vegatarian vehicle:vehical verify:verfiy visible:visable weird:wierd welcome:welcom,wellcome which:wich
  wishlist:wishlish,whislist writing:writting yacht:yatch
`);

// Made from the words above, but real words as well
const OTHER_WORDS = split(`
  aventure beginnes cancelation compete competed compliant compter counties employe employes exiting gradation leaning panning parters pervious planing programing projets provides retuning sipping sopping subscribes suppler supplies
  tending traveling
`);

// Real words in another language. They only count in a text that is written in English.
const ELSEWHERE = split(`
  accessoires adress adresses anonymus appointent apreciate arrivas attachent attenance benefis calender caracter certificats collectons colletions comercial commitent committe competitie complint consultat contribuions convenint creatie
  dashbord delicios designes developes diferent discoer discont eduction efective eficient enterpise entreprise excelent excellant exclusie excusive expeses expressin facilites favorits fmiliar fondation galery grammer happend imediate
  importat imposible incedible individul industris ingrediens initiatie innovatie institue instrutor langage langages larning lastest learing oficial orignal pacages passord plicy posible potentil previos profesional professin progres
  publically regster reinder relevat representatie restaurat restaurent scedule sceduled scedules serach servies signifiant significat strategis studens subscrie substitue suscribe suscription suscriptions tehnician testimonias tousers
  transer treding trendig trening trouses tutoral tutorals undertand valable vegetales vegetaran volunter wich wierd wokshop
`);

let known = null;
function mistakes() {
  if (known) return known;
  known = new Map();
  const right = new Set([...WORDS, ...OTHER_WORDS]);
  const add = (wrong, word) => !right.has(wrong) && !known.has(wrong) && known.set(wrong, word);
  for (const entry of OFTEN) {
    const [word, wrong] = entry.split(':');
    for (const w of wrong.split(',')) add(w, word);
  }
  for (const word of WORDS) {
    for (let i = 1; i < word.length - 1; i++) {
      add(word.slice(0, i) + word.slice(i + 1), word);
      if (i < word.length - 2) add(word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2), word);
    }
  }
  return known;
}
const elsewhere = new Set(ELSEWHERE);

// No addresses, file names, tags or parts of a longer name: recieve@shop.example, /img/recieve.png, #recieve, recieve_all
const TOKEN = /(?<![\w@#$./\\:&%=-])[A-Za-z]{4,20}(?![\w@/\\=(]|\.\w|:\/|-\w|\s*=>)/g;
const TWICE = /(?<![\w-])(the|and|of|your|our|with|for) \1(?![\w-])/i;

// Words that English texts are full of, and that no programming language uses
export const isEnglish = (text) => (text.match(/\b(?:the|your|our|you|are|please|we|have|will|here|about|more)\b/gi)?.length ?? 0) >= 4;

// [{ wrong, right }] for a text that people read
export function misspelledIn(text, { inEnglish = false } = {}) {
  const found = [];
  for (const [word] of text.matchAll(TOKEN)) {
    const low = word.toLowerCase();
    const right = mistakes().get(low);
    // recieveOrders is a name in the code.
    if (!right || /[a-z][A-Z]/.test(word) || (elsewhere.has(low) && !inEnglish)) continue;
    found.push({ wrong: word, right: word === word.toUpperCase() ? right.toUpperCase() : /^[A-Z]/.test(word) ? right[0].toUpperCase() + right.slice(1) : right });
  }
  const twice = TWICE.exec(text);
  if (twice) found.push({ wrong: twice[0], right: twice[1] });
  // The button of a sign-in that asks people to sing
  const song = /^\s*sing(?:[ -](in|up))\s*$/i.exec(text);
  if (song) found.push({ wrong: text.trim(), right: `sign ${song[1].toLowerCase()}` });
  return found;
}

// Tells each mistake once in a file, with the first place where it stands.
export function speller(tell, inEnglish) {
  const told = new Set();
  return (at, text) => {
    for (const { wrong, right } of misspelledIn(text, { inEnglish })) {
      if (told.has(wrong.toLowerCase())) continue;
      told.add(wrong.toLowerCase());
      tell(at, `"${shortened(wrong)}" should be "${right}"`);
    }
  };
}
