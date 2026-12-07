package in.queueless;

import in.queueless.service.RedFlagEngine;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class RedFlagEngineTest {

    private final RedFlagEngine engine = new RedFlagEngine();

    @Test
    void triggersOnEnglishChestPainWithSweating() {
        var res = engine.evaluate("I have severe chest pain and sweating since 20 minutes");
        assertTrue(res.triggered());
        assertNotNull(res.reason());
    }

    @Test
    void triggersOnHinglishChestPainAndPaseena() {
        var res = engine.evaluate("Mujhe seene mein tez dard ho raha hai aur paseena aa raha hai");
        assertTrue(res.triggered());
    }

    @Test
    void triggersOnBreathlessnessAndStrokeSigns() {
        assertTrue(engine.evaluate("Patient has saans nahi aa rahi and dizziness").triggered());
        assertTrue(engine.evaluate("Sudden face droop and slurred speech").triggered());
    }

    @Test
    void triggersOnInfantHighFever() {
        assertTrue(engine.evaluate("My 4 month old baby has high fever 104").triggered());
    }

    @Test
    void doesNotTriggerOnRoutineMildSymptoms() {
        assertFalse(engine.evaluate("3 din se halka bukhar aur gala kharab hai").triggered());
        assertFalse(engine.evaluate("Mild knee ache after walking").triggered());
    }
}
