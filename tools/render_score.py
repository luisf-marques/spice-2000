"""Render all or named scores: python3 tools/render_score.py [dryCrossing ...] (NumPy, SciPy, FFmpeg/libopus)."""
from argparse import ArgumentParser
from functools import lru_cache
from pathlib import Path
import subprocess

import numpy as np
from scipy.signal import butter, sosfilt


RATE = 48000
TAU = 2 * np.pi
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "audio"


def band(signal, low, high):
    return sosfilt(butter(2, [low, high], btype="bandpass", fs=RATE, output="sos"), signal)


@lru_cache(maxsize=128)
def tone(instrument, note, frames):
    t = np.arange(frames)/RATE
    freq = 440 * 2 ** ((note-69)/12)
    rng = np.random.default_rng(note*1000000+frames)
    noise = rng.standard_normal(frames)
    phase = TAU*freq*t
    swell = np.sin(np.pi*t/t[-1]).clip(0,1)
    if instrument == 'skin':
        skin = phase + TAU*1.8*(1-np.exp(-35*t))
        sound = np.sin(skin)*np.exp(-3.9*t)
        for ratio, strength, decay in [(1.59,.45,6),(2.14,.25,9),(3.17,.18,14)]:
            sound += strength*np.sin(ratio*skin)*np.exp(-decay*t)
        sound += (1.8*band(noise,120,950)+.42*band(noise,950,4200))*np.exp(-34*t)
        sound *= np.minimum(1,t/.003)*np.minimum(1,(t[-1]-t)/.09)
    elif instrument == 'horn':
        phase += TAU*freq*.005*np.exp(-8*t)+.16*np.sin(TAU*4.1*t)*swell
        sound = np.sin(phase)+.58*np.sin(2*phase)
        sound += swell*(.43*np.sin(3*phase)+.22*np.sin(4*phase)+.13*np.sin(5*phase))
        sound *= swell**.65
    elif instrument == 'gauge':
        sound = np.sin(phase)*np.exp(-5*t)+.5*np.sin(2.72*phase)*np.exp(-10*t)
        sound += (.25*np.sin(4.17*phase)+.8*band(noise,800,3800))*np.exp(-35*t)
        sound *= np.minimum(1,t/.002)*np.minimum(1,(t[-1]-t)/.06)
    elif instrument in ('iron','bell'):
        decay = 4 if instrument == 'iron' else .85
        sound = np.sin(phase)*np.exp(-decay*t)
        for ratio, strength in [(1.006,.38),(2.41,.47),(3.92,.24),(6.13,.14)]:
            sound += strength*np.sin(ratio*phase)*np.exp(-ratio*decay*t)
        sound += 1.2*band(noise,600,4600)*np.exp(-65*t)
        sound *= np.minimum(1,t/.002)*np.minimum(1,(t[-1]-t)/.11)
    elif instrument in ('bow','mute'):
        phase += .2*swell*np.sin(TAU*5.3*t)+.21*np.sin(TAU*.71*t)
        sound = np.sin(phase)+.43*np.sin(2*phase)+.29*np.sin(3*phase)
        sound += .16*band(noise,480,2300)
        if instrument == 'bow':
            sound += sum(.85/h*np.sin(h*phase) for h in range(4,9))
            sound *= swell**.8
        else:
            sound *= np.minimum(1,t/.04)*np.exp(-4*t)*swell**.25
    elif instrument == 'voice':
        # A scooped onset, then delayed vibrato and a rounded vowel opening into ah.
        phase += TAU*freq*.018*np.exp(-5*t)+.24*swell*np.sin(TAU*4.8*t)
        phase += .38*np.sin(TAU*.54*t)
        sound = np.zeros_like(t)
        for h in range(1, int(3600/freq)+1):
            hz = h*freq
            rounded = np.exp(-((hz-420)/180)**2)+.45*np.exp(-((hz-900)/190)**2)
            open_vowel = np.exp(-((hz-760)/210)**2)+.64*np.exp(-((hz-1220)/230)**2)
            weight = .38/h + (rounded*(1-swell)+open_vowel*swell)/np.sqrt(h)
            sound += weight*np.sin(h*phase)
        sound += .24*band(noise,850,3100)
        sound *= swell**.85
    else:
        phase += .45*np.sin(TAU*.17*t)
        sound = np.sin(phase)+.36*np.sin(2*phase)+.18*np.sin(3*phase)
        if instrument == 'reed':
            sound += .6*np.sin(phase*1.007)+.28*np.sin(4*phase)+.3*band(noise,240,1500)
        sound *= swell**2
    return sound.astype(np.float32)


class Theme:
    edge_seconds = .006
    layers = ('base','threat','battle')

    def __init__(self, name, bpm, roots, seed):
        self.name = name
        self.beat = RATE*60/bpm
        self.roots = roots
        self.rng = np.random.default_rng(seed)
        self.mix = np.zeros((round(len(roots)*16*self.beat),2),dtype=np.float32)

    def play(self, beat, instrument, note, length, gain, pan=0):
        start = round(beat*self.beat+self.rng.uniform(-.007,.007)*RATE) % len(self.mix)
        sound = tone(instrument,note,round(length*self.beat))
        stereo = sound[:,None]*(gain*np.sqrt([1-pan,1+pan]))
        count = min(len(sound),len(self.mix)-start)
        self.mix[start:start+count] += stereo[:count]
        self.mix[:len(sound)-count] += stereo[count:]

    def battle(self, b, root, section):
        for bar in range(4):
            start = b+bar*4
            for offset in self.accents:
                self.play(start+offset,'skin',root+3,2,.65 if offset==0 else .46)
                self.play(start+offset+.036,'skin',root+15,1.5,.32,.36)
            for offset in (1,2.5,3):
                self.play(start+offset,'skin',root+22,1,.29,-.5)
            if bar==3:
                for i in range(6):
                    self.play(start+2.5+i*.25,'skin',root+24-2*i,1,.16+.053*i,.6-.24*i)
            elif (section+bar)%2==0:
                self.play(start-1,'reed',root+7,5,.24,-.18)

    def render(self, layer, arrange):
        mix = self.mix
        mix.fill(0)
        for i,root in enumerate(self.roots):
            arrange(i*16,root,i)
        # Circular cross-channel reflections wrap the tails into the next phrase.
        for delay,gain in [(.037,.21),(.061,.18),(.109,.15),(.197,.14),(.341,.13),
                           (.527,.12),(.773,.095),(1.137,.08),(1.683,.055)]:
            mix[:] += gain*np.roll(mix[:,::-1],round(delay*RATE),axis=0)
        mix[:] = np.tanh(mix*1.35)
        edge = np.sin(np.linspace(0,np.pi/2,round(RATE*self.edge_seconds)))[:,None]**2
        mix[:len(edge)] *= edge
        mix[-len(edge):] *= edge[::-1]
        peak = np.max(np.abs(mix))
        if not np.isfinite(peak) or peak == 0:
            raise ValueError(f'Invalid audio for {self.name}-{layer}')
        mix[:] *= min(.56/peak,.145/np.sqrt(np.mean(mix**2)))
        subprocess.run([
            'ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(RATE),'-ac','2',
            '-i','pipe:0','-c:a','libopus','-b:a','112k',str(OUTPUT/f'{self.name}-{layer}.ogg')
        ],input=mix.astype('<f4',copy=False).tobytes(),check=True)


class Overture(Theme):
    layers = ('base','veyra','korran')

    def base(self, b, root, section):
        self.play(b-4,'drone',root,23,.19)
        self.play(b-2,'horn',root+12,10,.23,-.22)
        self.play(b,'skin',root+5,4,.46)
        for i in range(3 if section == 3 else 4):
            bar = b+4*i
            for offset, step in [(0,12),(1.5,19),(2.5,12),(3,24)]:
                self.play(bar+offset,'bow',root+step,1.25,.115+.018*i,.36 if step==19 else -.36)
        if section != 3:
            self.play(b+7.5,'skin',root+12,3,.24,.28)
            for offset, note in [(5,50),(8,57),(11,53 if section != 2 else 55)]:
                self.play(b+offset,'horn',note,5,.2,.18)

    def veyra(self, b, root, section):
        self.play(b-3,'bow',root+19,14,.18,-.46)
        self.play(b+4,'bow',root+24,13,.14,.38)
        for offset, note, length in [(0,62,5),(3,65,4),(6,69,6),(11,67,4),(13,62,5)]:
            if section == 3 and offset >= 6:
                break
            self.play(b+offset,'reed',note,length,.14,.23)
            self.play(b+offset,'bell',note,3,.052,-.51)

    def korran(self, b, root, section):
        for offset, step in [(0,12),(3,19),(6,15),(10,12)]:
            self.play(b+offset,'horn',root+step,5,.21,-.18)
        for i in range(2 if section == 3 else 4):
            bar = b+4*i
            for offset, step, strength in [(0,5,.57),(1.5,12,.31),(2.5,5,.4)]:
                self.play(bar+offset,'skin',root+step,2,strength,.17)
            self.play(bar+3,'iron',root+24,1.5,.12,-.48 if i%2 else .48)


class Harvest(Theme):
    accents = (0,2,3.5)

    def base(self, b, root, section):
        self.play(b-8,'drone',root,32,.22)
        self.play(b-5,'reed',root+19,18,.095,-.6)
        self.play(b+2,'reed',root+24,16,.075,.65)
        if section not in (2,5):
            for offset, interval, length in [(1,24,4),(4,31,5),(8,34 if section%2 else 36,6)]:
                self.play(b+offset,'voice',root+interval,length,.145,.26)
        for i, offset in enumerate((0,6,10) if section%2 else (0,8)):
            self.play(b+offset,'skin',root+7*(i%2),2,.19 if i==0 else .12)

    def threat(self, b, root, section):
        for offset, interval in [(5,19),(9,24),(12,22 if section%2 else 19)]:
            self.play(b+offset,'voice',root+interval,4,.14,-.42)
        self.play(b+2,'reed',root+12,14,.09,.48)


class Signal(Theme):
    accents = (0,1.5,2.75,3.5)

    def base(self, b, root, section):
        self.play(b-8,'drone',root,32,.22)
        self.play(b-3,'bow',root+19,16,.08,-.45)
        self.play(b+6,'voice',root+24,8,.09,.46)

    def threat(self, b, root, section):
        for offset, interval in [(0,31),(1,25),(3.5,24),(9,31),(10,25)]:
            self.play(b+offset,'reed',root+interval,1.6,.17,.42 if offset<8 else -.42)


class Basin(Theme):
    def base(self, b, root, section):
        self.play(b-6,'drone',root,28,.17)
        self.play(b,'horn',root+7,9,.18,-.31)
        self.play(b+5,'horn',root+12,8,.15,.33)
        if section%2:
            self.play(b+10,'horn',root+13,6,.11,.12)

    def threat(self, b, root, section):
        for bar in range(4):
            for offset, interval in [(0,0),(.75,12),(2,7),(3.5,1 if bar==3 else 0)]:
                self.play(b+4*bar+offset,'mute',root+interval,1.25,.36)

    def battle(self, b, root, section):
        for i, offset in enumerate((0,1.5,3,4,6.5,8,9.5,11,12,13.5,14.5,15)):
            self.play(b+offset,'skin',root+4,2,.62 if offset%4==0 else .38)
            self.play(b+offset+.06,'skin',root+16,1.5,.26,(-1)**i*.54)


class Crossing(Theme):
    edge_seconds = .024

    def base(self, b, root, section):
        self.play(b-7,'drone',root,30,.21)
        for bar in range(4):
            start = b+4*bar
            self.play(start,'skin',root,2,.3)
            self.play(start+2,'skin',root+7,2,.16)
            self.play(start+3.75,'mute',root+12,.7,.17,-.4)
        if section not in (2,6):
            self.play(b+.5,'horn',root+19,3,.14,-.48)
            self.play(b+3,'horn',root+22,2,.11,-.48)
            self.play(b+8,'horn',root+17,3,.072,.68)
            self.play(b+10.5,'horn',root+12,4,.08,.68)

    def threat(self, b, root, section):
        for bar in range(4):
            for i, offset in enumerate((.5,1,1.75,2.5,3)):
                self.play(b+4*bar+offset,'skin',root+12,1,.16+.08*(i%2),.32)
        for offset, interval, length in [(0,19,3),(3,22,1),(4,24,4),(10,17,2),(12,19,3)]:
            self.play(b+offset,'horn',root+interval,length,.21,-.1)

    def battle(self, b, root, section):
        for bar in range(4):
            start = b+bar*4
            for i, offset in enumerate((0,.75,1.5,2,3,3.5)):
                self.play(start+offset,'skin',root+(0 if i%3==0 else 7),2,.46)
                self.play(start+offset+.04,'skin',root+19,1,.24,-.36)
            self.play(start-.25,'horn',root+(12 if bar%2 else 7),2,.22,.23)


class Gauge(Theme):
    edge_seconds = .024

    def base(self, b, root, section):
        self.play(b-6,'drone',root,28,.16)
        self.play(b+2,'reed',root+19,16,.065,-.52)
        for i, offset in enumerate((0,.75,4,8,8.75,13.5)):
            self.play(b+offset,'gauge',root+(31 if i%3==1 else 36),1,.068,.46)
        if section not in (3,7):
            for offset, interval, length in [(1,31,4),(4.5,32,2),(6,27,3),(10,29,4)]:
                self.play(b+offset,'bow',root+interval,length,.11,-.24)

    def threat(self, b, root, section):
        self.play(b-4,'bow',root+12,15,.18,.23)
        self.play(b+6,'bow',root+19,11,.12,-.4)
        for i in range(16):
            self.play(b+i,'gauge',root+(31 if i%2 else 24),1,.14,-.35 if i%2 else .35)
            if i%2 == 0:
                self.play(b+i,'mute',root+7,1.5,.34)

    def battle(self, b, root, section):
        for bar in range(4):
            start = b+4*bar
            for offset in (0,1.5,2,3.75):
                self.play(start+offset,'skin',root,2,.42)
            for offset in (.5,2.5,3):
                self.play(start+offset,'skin',root+19,1,.28,.52)
            self.play(start+1,'bow',root+(17 if bar%2 else 15),2.5,.18,-.32)


class Freight(Theme):
    edge_seconds = .024

    def base(self, b, root, section):
        self.play(b-8,'drone',root,32,.18)
        for bar in range(4):
            start = b+4*bar
            for offset, interval in [(0,12),(1.5,19),(3,15 if bar%2 else 17)]:
                self.play(start+offset,'mute',root+interval,1,.3,-.23)
            for offset in (0,1.5,3):
                self.play(start+offset,'skin',root+7,1.5,.15,-.35)
            for offset in (.5,2,3.5):
                self.play(start+offset,'skin',root+17,1,.11,.55)
        if section%2:
            self.play(b+2,'bow',root+19,9,.086,.36)

    def threat(self, b, root, section):
        for bar in range(4):
            start = b+4*bar
            for i in range(8):
                self.play(start+i*.25,'skin',root+19-i,1,.08+.032*i,.56-.16*i)
            for offset, interval in [(2,24),(2.5,22),(3.5,19)]:
                self.play(start+offset,'mute',root+interval,1,.37,.32)

    def battle(self, b, root, section):
        for bar in range(4):
            start = b+4*bar
            for offset in (0,.75,1.5,2.5,3.25):
                self.play(start+offset,'skin',root,2,.48)
                self.play(start+offset+.05,'skin',root+12,1,.23,.42)
            self.play(start-.25,'bow',root+7,3,.23,-.26)


class Withdrawal(Theme):
    edge_seconds = .024
    figure = (12,19,15,19,22,19,15)

    def base(self, b, root, section):
        self.play(b-6,'drone',root,26,.14)
        for bar in range(2):
            start = b+8*bar
            for i, offset in enumerate((0,1.5,3,4,5.5,6.25,7.5)):
                self.play(start+offset,'skin',root,2,.61 if i in (0,3) else .34)
                self.play(start+offset+.05,'skin',root+12,1,.19,-.38)

    def threat(self, b, root, section):
        for bar in range(4):
            for i, interval in enumerate(self.figure):
                offset = 2 if bar%2 else 0
                self.play(b+4*bar+offset+i*.25,'mute',root+interval,.94,.47,-.36)
                if bar!=3 or section%2:
                    self.play(b+4*bar+2-offset+i*.25,'mute',root+interval+12,.79,.27,.47)

    def battle(self, b, root, section):
        for i, interval in enumerate(self.figure[:3]):
            self.play(b+i*2-3,'bow',root+interval,18,.14,.52-i*.52)
        self.play(b+5,'horn',root+self.figure[4],10,.13,.16)


class Keys(Theme):
    edge_seconds = .024
    layers = ('base','west','center','east')

    def base(self, b, root, section):
        self.play(b-8,'reed',root+7,32,.098)
        for bar in range(4):
            start = b+4*bar
            for offset in (0,1.75,2.5):
                self.play(start+offset,'skin',root+10,1.5,.39,-.35)
            for offset in ((.5,1,3,3.5) if bar%2 else (.75,2,3.25)):
                self.play(start+offset,'skin',root+22,1,.25,.52)

    def west(self, b, root, section):
        for offset, interval, length in [(0,19,3),(2.5,22,2),(5,24,4),(12,19,3)]:
            self.play(b+offset,'voice',root+interval,length,.15,-.56)

    def center(self, b, root, section):
        for offset, interval, length in [(1,31,2),(4,27,3),(7,29,3),(9.5,27,4)]:
            self.play(b+offset,'voice',root+interval,length,.16)

    def east(self, b, root, section):
        for offset, interval, length in [(3,34,3),(6,36,2),(10,34,2),(12,31,4)]:
            self.play(b+offset,'voice',root+interval,length,.14,.56)


class Measure(Theme):
    edge_seconds = .024
    accents = (0,1.5,2,3.5)

    def base(self, b, root, section):
        self.play(b-8,'drone',root,32,.15)
        for bar in range(4):
            for offset, interval in [(0,0),(1.5,7),(2,12),(3.5,7)]:
                self.play(b+4*bar+offset,'mute',root+interval,1.5,.46,-.52)
        # Four bars of three against four bars of four, then a breath.
        for i, interval in enumerate((31,27,29,24)):
            self.play(b+3*i,'voice',root+interval,3,.17,.55)

    def threat(self, b, root, section):
        self.play(b-7,'reed',root+7,28,.1)
        for bar, interval in enumerate((31,27,29,24)):
            start = b+4*bar
            self.play(start,'voice',root+interval,4,.19,.22)
            for offset, pitch in [(0,0),(1.5,7),(2,12),(3.5,7)]:
                self.play(start+offset,'mute',root+pitch,1.5,.46,-.22)
            self.play(start,'skin',root,2,.29)


class Handover(Theme):
    def handover(self, b, root, section):
        self.play(b+1,'reed',root+19,14,.082,-.42)
        self.play(b+1,'drone',root,14,.115)
        for offset, interval, length in [(1,24,4),(4,31,5),(8,36,6)]:
            self.play(b+offset,'voice',root+interval,length,.145,.26)


class Pump(Theme):
    accents = (0,.75,2.5)

    def base(self, b, root, section):
        self.play(b-6,'drone',root,28,.19)
        for bar in range(4):
            start = b+4*bar
            for offset, interval in [(0,0),(.75,7),(2.5,3),(3,0)]:
                self.play(start+offset,'mute',root+interval,1.5,.35,-.18)
            self.play(start,'skin',root,2,.28)
            self.play(start+2.5,'skin',root+12,1,.14,.3)
        if section%3 != 2:
            for offset, interval, length in [(0,12,4),(3,19,3),(5.5,15,2)]:
                self.play(b+offset,'horn',root+interval,length,.15,-.37)

    def threat(self, b, root, section):
        for bar in range(4):
            for offset, interval in [(.75,19),(1.5,24),(3,15 if bar%2 else 12)]:
                self.play(b+4*bar+offset,'iron',root+interval,1.6,.21,.48 if bar%2 else -.48)


class Toll(Theme):
    accents = (0,1.5,2,3.75)

    def base(self, b, root, section):
        self.play(b-5,'reed',root,26,.15)
        for i, offset in enumerate((0,.5,2.75,6,6.5,10,12.75)):
            self.play(b+offset,'horn',root+(24 if i%2 else 19),.93,.19,(-1)**i*.58)
            self.play(b+offset,'gauge',root+31,.75,.07)

    def threat(self, b, root, section):
        for i in range(16):
            self.play(b+i,'skin',root+7,1.75,.38 if i%4==0 else .23)
            self.play(b+i+.5,'mute',root+(12 if i%2 else 19),.9,.19,.28)
        self.play(b+7,'horn',root+12,8,.13,-.3)


class Train(Theme):
    accents = (0,1.25,2.75,3.5)

    def base(self, b, root, section):
        self.play(b-8,'drone',root,32,.18)
        self.play(b-2,'bow',root+7,15,.09,.3)
        for offset, interval, length in [(2,24,5),(6,22,2),(8,17,6)]:
            self.play(b+offset,'reed',root+interval,length,.18,-.35)

    def threat(self, b, root, section):
        for i in range(8):
            start = b+2*i
            self.play(start,'skin',root+5,1.3,.35,-.3)
            self.play(start+.25,'skin',root+17,1,.24,.35)
            self.play(start+1,'mute',root+(12,15,19,17)[i%4],1,.23)
            self.play(start+1.25,'iron',root+12,.74,.14,.38)


class Market(Theme):
    accents = (0,.5,1.5,3)

    def base(self, b, root, section):
        self.play(b-4,'bow',root,21,.16,-.24)
        self.play(b+5,'reed',root+7,11,.09,.45)
        for offset, interval in [(0,19),(1,22),(4.5,15),(8,19),(9,22),(10,24),(13,19)]:
            self.play(b+offset,'mute',root+interval,1.6,.25,-.47)
            self.play(b+offset,'skin',root+7,1.5,.16)

    def threat(self, b, root, section):
        for bar in range(4):
            for offset, interval in [(0,12),(.5,19),(2,15),(3.25,12)]:
                start = b+4*bar+offset
                self.play(start,'iron',root+interval,1.75,.33,.44)
                self.play(start+.04,'skin',root,1.5,.27,-.2)


class Receipts(Theme):
    accents = (0,2.5,3.25)

    def base(self, b, root, section):
        self.play(b-7,'drone',root,30,.18)
        for offset, interval, length in [(0,12,5),(4,15,4),(7,17,2),(9,19,4),(12,12,4)]:
            self.play(b+offset,'bow',root+interval,length,.13,-.53)
        self.play(b+8,'bell',root+31,5,.035,.28)

    def threat(self, b, root, section):
        for offset, interval, length in [(1,31,3),(3.5,27,2),(5,24,4),(9,22,4),(12,24,4)]:
            self.play(b+offset,'bow',root+interval,length,.15,.53)
            self.play(b+offset,'mute',root+interval-12,1.5,.19,.35)


class Chains(Theme):
    accents = (0,.75,1,2,2.75)

    def base(self, b, root, section):
        self.play(b-6,'drone',root,28,.19)
        for start in (b,b+8):
            for offset, interval in [(0,7),(1.5,12),(2,13),(5,7)]:
                self.play(start+offset,'horn',root+interval,1.4,.21,-.37)
                self.play(start+offset,'skin',root,2,.21,.21)

    def threat(self, b, root, section):
        for start in (b,b+8):
            for offset, interval, length in [(2.5,19,2),(4,17,2),(5.5,15,1.5),(6.5,12,2)]:
                self.play(start+offset,'horn',root+interval,length,.19,.44)
            for offset in (3,4,6,7):
                self.play(start+offset,'iron',root+12,1,.15)


class Retreat(Theme):
    def column(self, b, root, pan):
        for bar in range(4):
            for i, offset in enumerate((0,.75,1.5,3,3.25) if pan<0 else (.5,1,2,2.5,3.75)):
                self.play(b+4*bar+offset,'skin',root+7*(i%2),1.6,.43 if i in (0,2) else .24,pan)

    def base(self, b, root, section):
        self.column(b,root,-.52)
        self.play(b-6,'reed',root+7,28,.12)

    def threat(self, b, root, section):
        self.column(b,root+5,.52)
        self.play(b+4,'horn',root+12,8,.14,.26)

    def battle(self, b, root, section):
        for i in range(8):
            self.play(b+2*i,'bow',root+(19,17,15,12)[i%4],2.4,.17,(-1)**i*.31)
            self.play(b+2*i,'skin',root,2,.48)
            self.play(b+2*i+1.5,'iron',root+12,1,.23)


class Witness(Theme):
    layers = ('base','west','center','east','battle')
    accents = (0,1.75,3.5)

    def base(self, b, root, section):
        self.play(b-8,'drone',root,32,.16)
        self.play(b-4,'reed',root+12,18,.09,-.35)
        for offset, interval in [(1,19),(6,22),(11,24)]:
            self.play(b+offset,'voice',root+interval,5,.105,.24)

    def west(self, b, root, section):
        for offset in (0,4,8,12):
            self.play(b+offset,'bell',root+24,5,.18,-.63)

    def center(self, b, root, section):
        for offset in (1.5,5.5,9.5,13.5):
            self.play(b+offset,'bell',root+31,5,.17)

    def east(self, b, root, section):
        for offset in (3,7,11,15):
            self.play(b+offset,'bell',root+34,5,.16,.63)


class Charter(Pump):
    accents = (0,1.5,2.5,3)

    def threat(self, b, root, section):
        self.play(b-3,'reed',root+7,22,.13,.18)
        for offset, interval, length in [(7,27,3),(9,31,3),(11,29,2),(12.5,24,4)]:
            self.play(b+offset,'voice',root+interval,length,.2,.46)
            self.play(b+offset,'bell',root+interval,4,.068,-.43)


if __name__ == '__main__':
    OUTPUT.mkdir(exist_ok=True)
    scores = {
        'menu': (Overture,72,[26,22,29,24],2000),
        'firstLight': (Harvest,64,[26,26,29,24,26,31,29,24],3001),
        'brokenSignal': (Signal,76,[25,26,25,23,28,26,23,25],3002),
        'spiceWar': (Basin,84,[29,29,25,28,29,32,30,28],3003),
        'dryCrossing': (Crossing,68,[28,28,26,31,28,33,31,26],3004),
        'brassGauge': (Gauge,72,[30,27,25,29,30,32,27,25],3005),
        'emptyFreight': (Freight,92,[24,27,24,29,31,27,26,24],3006),
        'longWithdrawal': (Withdrawal,104,[26,29,26,24,31,29,24,26],3007),
        'nineKeys': (Keys,78,[28,31,26,28,33,31,28,26],3008),
        'commonMeasure': (Measure,80,[26,31,29,24,26,22,24,26],3009),
        'redDust': (Pump,72,[29,29,25,27,32,27],4001),
        'tollOfIron': (Toll,88,[27,28,27,24,30,28],4002),
        'lastTrain': (Train,108,[26,29,24,26,31,29],4003),
        'boneMarket': (Market,84,[28,25,30,28,31,25],4004),
        'twoReceipts': (Receipts,66,[25,28,30,23,25,32],4005),
        'defaultDebt': (Chains,96,[30,26,29,30,25,28],4006),
        'rearGuard': (Retreat,112,[24,26,27,22,29,26],4007),
        'witnessStones': (Witness,76,[28,31,26,33,31,26],4008),
        'charterGate': (Charter,80,[29,29,25,27,32,34,27,29],4009),
    }
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('scores',nargs='*')
    for name in parser.parse_args().scores or scores:
        if name not in scores:
            parser.error(f'Unknown score {name}')
        arrangement, bpm, roots, seed = scores[name]
        theme = arrangement(name,bpm,roots,seed)
        for layer in theme.layers:
            theme.render(layer,getattr(theme,layer))
        if name == 'commonMeasure':
            coda = Handover(name,96,[26],3010)
            coda.render('handover',coda.handover)
        tone.cache_clear()
