package in.queueless.service;

import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

@Service
public class RedFlagEngine {

    public record RedFlagResult(boolean triggered, String reason) {}

    private record Rule(String reason, List<Pattern> patterns) {}

    private static final List<Rule> RULES = List.of(
            new Rule("Chest pain with sweating or cardiac radiation signs", List.of(
                    Pattern.compile("chest\\s*pain.*(sweat|paseena|arm|jaw|tight|pressure|dizzy)", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("(sweat|paseena).*(chest\\s*pain|seene|chhati)", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("(seene|chhati|sina)\\s*(me|mein|m)?\\s*(tez|bahut|bhaari)?\\s*dard.*(paseena|pasina|saans|ghabrahat|chakkar)", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("सीने\\s*में\\s*दर्द.*(पसीना|सांस|घबराहट)", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("Acute breathlessness or respiratory distress", List.of(
                    Pattern.compile("(can't|cannot|unable to|hard to|difficulty)\\s*breathe", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("severe\\s*breathless|gasping\\s*for\\s*air", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("saans\\s*(nahi|na|lene\\s*mein\\s*bahut|phool)\\s*(aa\\s*rahi|dikkat|takleef)?", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("dum\\s*ghut", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("सांस\\s*(नहीं|लेने\\s*में\\s*दिक्कत|फूल)", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("Possible stroke signs (facial droop, slurred speech, or unilateral weakness)", List.of(
                    Pattern.compile("face\\s*droop|slurred\\s*speech|one[- ]sided\\s*weakness|sudden\\s*paralysis", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("ek\\s*taraf\\s*(kamzori|sunn|lakwa)|muh\\s*tedha|bolne\\s*mein\\s*(dikkat|ladkhada)", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("लकवा|मुंह\\s*टेढ़ा|एक\\s*तरफ\\s*कमजोरी", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("Heavy or uncontrolled bleeding", List.of(
                    Pattern.compile("heavy\\s*bleeding|uncontrolled\\s*bleeding|vomiting\\s*blood|coughing\\s*up\\s*blood", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("bahut\\s*(zyada\\s*)?khoon|khoon\\s*ki\\s*ulti|khoon\\s*nikal\\s*raha\\s*ruk\\s*nahi", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("खून\\s*की\\s*उल्टी|बहुत\\s*खून", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("Active seizure or loss of consciousness", List.of(
                    Pattern.compile("\\b(seizure|seizures|convulsion|unconscious|fainted|passed\\s*out)\\b", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("\\b(mirgi|daura|behosh|behoshi)\\b", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("दौरा|बेहोश|मिर्गी", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("Severe allergic reaction / airway swelling", List.of(
                    Pattern.compile("(throat|tongue|lips)\\s*swelling|anaphylaxis|severe\\s*allergic\\s*reaction", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("gala\\s*sooj|jeebh\\s*sooj", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("Self-harm or suicidal ideation", List.of(
                    Pattern.compile("suicid|kill\\s*myself|end\\s*my\\s*life|want\\s*to\\s*die", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("khudkushi|marna\\s*chaht|jeena\\s*nahi", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("आत्महत्या|मरना\\s*चाहता", Pattern.CASE_INSENSITIVE)
            )),
            new Rule("High fever in an infant", List.of(
                    Pattern.compile("(infant|newborn|baby|month\\s*old|mahine\\s*ka\\s*bachcha).*(high\\s*fever|tez\\s*bukhar|103|104|105)", Pattern.CASE_INSENSITIVE),
                    Pattern.compile("(high\\s*fever|tez\\s*bukhar|103|104|105).*(infant|newborn|baby|month\\s*old|mahine\\s*ka\\s*bachcha)", Pattern.CASE_INSENSITIVE)
            ))
    );

    public RedFlagResult evaluate(String text) {
        if (text == null || text.isBlank()) {
            return new RedFlagResult(false, null);
        }
        String normalized = text.trim().toLowerCase(Locale.ROOT);
        for (Rule rule : RULES) {
            for (Pattern p : rule.patterns()) {
                if (p.matcher(normalized).find()) {
                    return new RedFlagResult(true, rule.reason());
                }
            }
        }
        return new RedFlagResult(false, null);
    }
}
