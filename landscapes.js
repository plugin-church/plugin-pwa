// Small, deterministic vector scenes. The same artwork fills the cards and detail views.
const landscape = (() => {
    const pine = (x,y,h,fill) => `<path transform="translate(${x} ${y}) scale(${h/100})"
        d="M0-100L-12-68L-6-70L-19-44L-11-48L-24-20L-15-24L-30 0H30L15-24L24-20L11-48L19-44L6-70L12-68Z" fill="${fill}"/>`;
    const woods = (x,y,n,step,h,fill,slope=0) => Array.from({length:n},(_,i)=>
        pine(x+i*step,y+i*slope,h*(0.57+0.43*Math.sin(41*i+x)**2),fill)).join('');
    const birds = `<path d="M394 100q10-4 17 4 4-10 14-12m9 24q6-3 11 3 2-8 11-9m-69 20q7-3 12 3 3-8 12-9"
        fill="none" stroke="#284840" stroke-width="3" stroke-linecap="round"/>`;
    const lake = `
        <path fill="#e2edcf" d="M0 0h800v460H0z"/>
        <path fill="#ffd697" d="M0 89Q110 60 265 123T590 101T800 83V390H0Z"/>
        <circle cx="546" cy="150" r="95" fill="#fff6c9"/>
        <path fill="#fff4d8" d="M26 71h257q-21-13-65-11-43-43-95-5-58-2-97 16M574 113h226V81q-72-19-105 14-76 2-121 18"/>
        <path fill="#daa676" d="M0 172l90-41 64 48 123-91 117 104 94-46 39 15 87-44 74 57 112-46v230H0Z"/>
        <path fill="#70938a" d="M0 151l86 45 179-123 106 81 30-2 75 58 152-72 172 80v105H0Z"/>
        <path fill="#3c6967" d="M53 236l154-89 58-74-9 50 42 42-34-11 60 63 46-63 63 75 176-68 54-41 137 69v110H0Z"/>
        <path fill="#fff4d7" d="M112 178L265 73l106 81-62-20-17 5-28-31-47 52 10-23-59 32 14-16Z
            M539 209l124-89 67 34-52-9-15-14-37 32 4-11Z"/>
        <path fill="#284f4f" d="M0 114L278 250l137 13 132-40 253-62v169H0Z"/>
        ${woods(0,152,25,12,62,'#284f4f',5)}${woods(577,240,21,12,48,'#284f4f',-3)}
        <path fill="#70b7af" d="M0 269h800v231H0z"/>
        <path fill="#ffdda4" d="M416 269h230l-117 8 63 5-120 8 148 2-104 9 64 9-111 5 43 7-72 18 16-17-79-7 75-7-54-6 67-12-42-6 87-6z"/>
        <path d="M99 284h213m-130 19h154m209 25h174m-390 13h143m-235 24h180m66-85h31m-10 68h62" stroke="#c0dec1" stroke-width="4"/>
        <path fill="#1f5b50" d="M0 202l266 95 82 10-348 28zM800 213L580 299l-54 17 274-10Z"/>
        ${woods(-5,222,23,12,102,'#1f5b50',3.5)}${woods(602,302,17,13,102,'#1f5b50',-3)}
        <path fill="#123e39" d="M0 264l214 91 191 58 395-104v191H0Z"/>
        ${woods(2,318,14,17,245,'#123e39',5)}${woods(618,367,12,17,205,'#123e39',-6)}
        ${woods(-11,394,8,23,325,'#0d342f',5)}${woods(693,429,6,24,360,'#0d342f',-10)}
        ${birds}`;
    const coast = `
        <path fill="#96ced2" d="M0 0h800v500H0z"/>
        <circle cx="372" cy="158" r="89" fill="#fff1bd"/>
        <path fill="#fff7d9" d="M28 126h288q-36-33-94-32-72-68-131 6Z"/>
        <path fill="#558787" d="M0 135q120 59 175 58t139 48H0Z"/>
        <path fill="#16838a" d="M0 236h800V500H0z"/>
        <path fill="#f9cb8a" d="M800 246C246 328 567 387 0 478v22h800Z"/>
        <path fill="none" stroke="#e4f6ec" stroke-width="11" d="M800 246C246 328 567 387 0 478M0 298h165m-114 47h203m48-82h129"/>
        <path fill="#3e554c" d="M800 78l-225 80-39 126-89 48 353 64Z"/>
        <path fill="#72a571" d="M800 78l-225 80-31 99 256-103Z"/>
        <path fill="#203e36" d="M0 321l168 85 93 94H0zM800 284L386 500H800Z"/>
        ${woods(656,132,7,24,146,'#213f34',-4)}${pine(132,407,283,'#203e36')}${birds}`;
    const canyon = `
        <path fill="#ffce8b" d="M0 0h800v500H0z"/>
        <circle cx="485" cy="136" r="92" fill="#fff1c0"/>
        <path fill="#db8152" d="M0 154L202 270l82-38 18-131h64l20 54 32 8 19 87 363-43v293H0z"/>
        <path fill="#a94729" d="M0 101l154 31 26 90 41 28 4 69 257 43 72-111 39-8 27-180 180-41v478H0Z"/>
        <path fill="#ffa459" d="M800 71l-160 35-16 57 176-41zM0 133l152 32 9 34L0 184Zm300 33h74l-8 15h-69Z"/>
        <path fill="#762f2b" d="M0 241l159 29 25 33 154 59 127 4 177-81 31-110 127-17v342H0Z"/>
        <path fill="#ffbc73" d="M371 352q161 17 58 42T485 500H273q-79-70 96-101t2-47Z"/>
        <path fill="#472d2c" d="M0 362l300 138H0zM800 285L521 500H800Z"/>${birds}`;
    const forest = `
        <path fill="#f4dc91" d="M0 0h800v500H0z"/>
        <circle cx="366" cy="136" r="82" fill="#fffae2"/>
        ${woods(0,308,40,21,180,'#aeb96a')}
        <path fill="#658351" d="M0 172l393 131 407-82v279H0Z"/>
        ${woods(5,256,14,25,268,'#658351',4)}${woods(460,310,16,23,297,'#658351',-3)}
        <path fill="#285844" d="M0 222l408 158 392-121v241H0Z"/>
        ${woods(43,331,7,46,346,'#285844',9)}${woods(550,370,6,48,395,'#285844',-10)}
        <path fill="#e6be72" d="M418 322q-116 44 13 77t21 101H262q239-55 128-91t28-87Z"/>
        ${woods(42,500,4,49,695,'#113b2f')}${woods(606,502,5,55,594,'#113b2f')}`;
    const scenes = {lake,coast,canyon,forest};
    return id => `<svg class="scene" aria-hidden="true" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice">
        ${scenes[id]}</svg>`;
})();
