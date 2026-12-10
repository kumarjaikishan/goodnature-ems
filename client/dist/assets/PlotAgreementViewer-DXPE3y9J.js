import{r as e}from"./rolldown-runtime-hePW80VL.js";import{$n as t,B as n,qn as r,t as i}from"./vendor-react-DFj0gU5y.js";import{A as a,j as o}from"./index-EfZfiVPG.js";import{t as s}from"./toast-C1iAvmEZ.js";import{t as c}from"./axios-B4vZXNpZ.js";import{n as l,t as u}from"./plotBookingHelpers-D6AATGb1.js";import{t as d}from"./PlotAgreementEnglish-Dn03zDk7.js";var f=e(t(),1),p=i(),m=e=>{if(!e||e===0)return`Zero Rupees Only`;let t=[``,`One`,`Two`,`Three`,`Four`,`Five`,`Six`,`Seven`,`Eight`,`Nine`,`Ten`,`Eleven`,`Twelve`,`Thirteen`,`Fourteen`,`Fifteen`,`Sixteen`,`Seventeen`,`Eighteen`,`Nineteen`],n=[``,``,`Twenty`,`Thirty`,`Forty`,`Fifty`,`Sixty`,`Seventy`,`Eighty`,`Ninety`],r=e=>{if(e===0)return``;let r=``;return e>=100&&(r+=t[Math.floor(e/100)]+` Hundred `,e%=100),e>0&&(r&&(r+=`and `),r+=e<20?t[e]:n[Math.floor(e/10)]+(e%10?`-`+t[e%10]:``)),r.trim()},i=e=>{if(e===0)return``;let t=``;return e>=1e7&&(t+=i(Math.floor(e/1e7))+` Crore `,e%=1e7),e>=1e5&&(t+=r(Math.floor(e/1e5))+` Lakh `,e%=1e5),e>=1e3&&(t+=r(Math.floor(e/1e3))+` Thousand `,e%=1e3),e>0&&(t+=r(e)),t.trim()},a=Math.floor(e),o=Math.round((e-a)*100),s=i(a);if(o>0){let e=o<20?t[o]:n[Math.floor(o/10)]+(o%10?`-`+t[o%10]:``);s+=` and `+e+` Paise`}return s?`${s} Rupees Only`:`Zero Rupees Only`},h=()=>{let{id:e}=o(),t=a(),[i,h]=(0,f.useState)(null),[g,_]=(0,f.useState)([]),[v,y]=(0,f.useState)([]),[b,x]=(0,f.useState)(10.88),[S,C]=(0,f.useState)(!0);(0,f.useEffect)(()=>{e&&Promise.all([c.get(`/plots/bookings/${e}`),c.get(`/plots/bookings/${e}/installments`).catch(()=>({data:{data:[]}})),c.get(`/plots/receipts/list?bookingId=${e}`).catch(()=>({data:{data:[]}})),c.get(`/plots/rate-config`).catch(()=>({data:{data:null}}))]).then(([e,t,n,r])=>{h(e.data.data),_(t.data.data||[]),y(n.data?.data||[]),r.data?.data?.interestRatePercent!==void 0&&x(Number(r.data.data.interestRatePercent)),C(!1)}).catch(()=>{c.get(`/plots/product-bookings/${e}`).then(e=>{let t=e.data?.data;h(t),_(t?.installments||[]),y(t?.collections||[]),c.get(`/plots/rate-config`).then(e=>{e.data?.data?.interestRatePercent!==void 0&&x(Number(e.data.data.interestRatePercent))}).catch(()=>{}).finally(()=>C(!1))}).catch(e=>{console.error(`Failed to load agreement booking details:`,e),s.error(`Failed to load agreement details`),C(!1)})})},[e]),(0,f.useEffect)(()=>{if(i){let e=(i.customerId||{}).name||i.customerName||`Customer`,t=document.title;return document.title=`${e} Agreement`,()=>{document.title=t}}},[i]);let w=()=>{window.print()};if(S)return(0,p.jsx)(`div`,{className:`flex items-center justify-center min-h-screen bg-slate-50`,children:(0,p.jsx)(`div`,{className:`w-8 h-8 border-4 border-slate-200 border-t-emerald-500 rounded-full animate-spin`})});if(!i)return(0,p.jsxs)(`div`,{className:`flex flex-col items-center justify-center min-h-screen bg-slate-50 gap-4`,children:[(0,p.jsx)(`p`,{className:`text-sm font-bold text-slate-500`,children:`Booking details not found or permission denied.`}),(0,p.jsx)(`button`,{onClick:()=>t(`/dashboard/plots/reports`),className:`px-4 py-2 bg-slate-800 text-white rounded text-xs font-bold`,children:`Go Back`})]});let T=i.customerId||{},E=i.dimensionsSnapshot||i.productId?.dimensions||{},D=u(i)||Number(i.plotId?.plotSize||i.plotId?.area||i.totalAreaSqFt||E.totalAreaSqFt||i.productId?.areaSqFt||0),O=i.landSourcing&&i.landSourcing.length>0?i.landSourcing[0]:{},k=i.landSourcing&&i.landSourcing.length>0?Array.from(new Set(i.landSourcing.map(e=>e.khataNumber||e.agreementId?.khataNumber).filter(Boolean))).join(`, `):``,A=i.landSourcing&&i.landSourcing.length>0?Array.from(new Set(i.landSourcing.map(e=>e.khesraNumber||e.agreementId?.khesraNumber).filter(Boolean))).join(`, `):``,j=O.mauja||O.agreementId?.mauja||i.mauza||`Samsera`,M=i.plotId?{...i.plotId,plotNumber:l(i,i.plotId?.plotNumber||`N/A`),plotSize:D,area:D,areaSqFt:D}:{plotNumber:E.dimensionLabel||i.productId?.productCode||i.productId?.productName||i.planName||i.bookingNumber||`N/A`,plotSize:D,area:D,areaSqFt:D,dimensions:E,khataNo:k||O.khataNumber||O.agreementId?.khataNumber||`56`,khesraNo:A||O.khesraNumber||O.agreementId?.khesraNumber||`358`,mauza:j,city:i.projectId?.location?.city||`Rajgir`,district:i.projectId?.location?.district||`Nalanda`,state:i.projectId?.location?.state||`Bihar`},N=i.plotId?.seriesId||{seriesName:i.projectName||i.projectId?.name||`Nalanda New City`,projectArea:`19.5 Acres Approx.`,city:i.projectId?.location?.city||`Rajgir`,district:i.projectId?.location?.district||`Nalanda`,state:i.projectId?.location?.state||`Bihar`,khataNo:M.khataNo},P=e=>{if(e>3&&e<21)return`${e}th`;switch(e%10){case 1:return`${e}st`;case 2:return`${e}nd`;case 3:return`${e}rd`;default:return`${e}th`}},F=Math.max(0,Number(i.plotValue||i.totalAmount||0)-Number(i.discount||0)),I=i.scheme===`FULL_PAYMENT`||i.paymentType===`FULL_PAYMENT`,L=i.totalPaid===void 0?Math.max(0,F-Number(i.remainingAmount||0)):Number(i.totalPaid||0),R=(g||[]).find(e=>e.installmentNumber===0),z=I?F:i.downPayment||i.downpaymentAmount||i.bookingAmount||R?.dueAmount||(i.downpaymentRate&&D>0?i.downpaymentRate*D:Math.round(F*.4)),ee=L>=z-1,B=null;if(i.agreementDate)B=new Date(i.agreementDate);else{let e=(v||[]).filter(e=>(e.status||`APPROVED`).toUpperCase()!==`REJECTED`).sort((e,t)=>new Date(e.paymentDate||e.createdAt)-new Date(t.paymentDate||t.createdAt)),t=0;for(let n of e)if(t+=Number(n.amount||0),t>=z-1){B=new Date(n.paymentDate||n.createdAt);break}if(!B){if(R&&R.paidDate)B=new Date(R.paidDate);else if(e.length>0){let t=e[e.length-1];B=new Date(t.paymentDate||t.createdAt)}else B=new Date(i.bookingDate||i.createdAt)}}let V=B.getDate(),H=B.toLocaleDateString(`en-IN`,{month:`long`}),U=B.getFullYear(),W=`${P(V)} Day of ${H} ${U}`;if(!ee)return(0,p.jsx)(`div`,{className:`flex flex-col items-center justify-center min-h-screen bg-slate-50 p-6`,children:(0,p.jsxs)(`div`,{className:`bg-white border border-amber-200 shadow-xl rounded-2xl p-8 max-w-lg w-full text-center space-y-4`,children:[(0,p.jsx)(`div`,{className:`w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto text-2xl font-bold`,children:`⚠️`}),(0,p.jsx)(`h2`,{className:`text-xl font-black text-slate-800`,children:`Agreement Locked`}),(0,p.jsxs)(`p`,{className:`text-xs text-slate-600 leading-relaxed`,children:[`The legal plot agreement for Booking `,(0,p.jsxs)(`strong`,{className:`font-mono text-slate-900`,children:[`#`,i.bookingNumber]}),` (Plot `,(0,p.jsxs)(`strong`,{className:`text-slate-900`,children:[`#`,M.plotNumber]}),`) can only be generated and printed `,(0,p.jsx)(`strong`,{className:`text-emerald-700`,children:`after the downpayment is fully completed`}),`.`]}),(0,p.jsxs)(`div`,{className:`bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-2 text-left`,children:[(0,p.jsxs)(`div`,{className:`flex justify-between`,children:[(0,p.jsx)(`span`,{className:`text-slate-500`,children:`Scheme:`}),(0,p.jsx)(`span`,{className:`font-bold text-slate-800`,children:I?`One Time (Full Payment)`:`EMI (Monthly Installment)`})]}),(0,p.jsxs)(`div`,{className:`flex justify-between`,children:[(0,p.jsx)(`span`,{className:`text-slate-500`,children:`Downpayment Required:`}),(0,p.jsxs)(`span`,{className:`font-bold text-amber-700`,children:[`₹`,z.toLocaleString(`en-IN`)]})]}),(0,p.jsxs)(`div`,{className:`flex justify-between`,children:[(0,p.jsx)(`span`,{className:`text-slate-500`,children:`Amount Paid So Far:`}),(0,p.jsxs)(`span`,{className:`font-bold text-slate-800`,children:[`₹`,L.toLocaleString(`en-IN`)]})]}),(0,p.jsxs)(`div`,{className:`flex justify-between border-t border-slate-200 pt-2`,children:[(0,p.jsx)(`span`,{className:`text-slate-500`,children:`Pending Downpayment:`}),(0,p.jsxs)(`span`,{className:`font-bold text-rose-600`,children:[`₹`,Math.max(0,z-L).toLocaleString(`en-IN`)]})]})]}),(0,p.jsxs)(`div`,{className:`flex items-center justify-center gap-3 pt-2`,children:[(0,p.jsx)(`button`,{onClick:()=>t(-1),className:`px-4 py-2 border border-slate-300 text-slate-700 text-xs font-bold rounded-xl hover:bg-slate-100 transition cursor-pointer`,children:`Back`}),(0,p.jsx)(`button`,{onClick:()=>t(i.paymentType?`/dashboard/plots/collections/products/add?bookingId=${i._id}`:`/dashboard/plots/collections/downpayment/add?bookingId=${i._id}`),className:`px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-sm transition cursor-pointer`,children:`Collect Downpayment`})]})]})});let G=T.name||i.customerName||`Allottee`,K=z,q=Math.max(0,F-K),J=(g||[]).filter(e=>e.installmentNumber>0),Y=I?0:J.length||i.installmentCount||i.tenureMonths||0,X=I?0:i.monthlyEmi||i.installmentAmount||i.emiAmount||J[0]?.dueAmount||(Y>0?Math.round(q/Y):0),Z=J.length>0?J[J.length-1]:null,Q=Z?Z.dueAmount||Z.principalDue:X,$=X===Q,te=J.length>1?J.filter(e=>(e.dueAmount||e.principalDue)===X).length:Y-+!$,ne=X*5e-4,re={booking:{...i,scheme:I?`FULL_PAYMENT`:`INSTALLMENT`,paymentMode:i.collections?.[0]?.paymentMode||i.paymentMode||`WIRE TRANSFER / CHEQUE / DD`,agreementNumber:i.agreementNumber||i.bookingNumber,plotNumber:M.plotNumber,plotAreaSqFt:M.plotSize,landSourcing:i.landSourcing||[],receipts:v||[]},customer:T,plot:M,series:N,formattedDate:W,completionDate:B,installments:g,netPlotValue:F,customerName:G,downpaymentAmount:K,downpaymentRequired:z,paidAmount:L,remainingBalanceAmount:q,installmentCount:Y,standardEmiAmt:X,lastEmiAmt:Q,isEmiUniform:$,regularEmiCount:te,dailyLateFineAmt:ne,refundRatePercent:b,numberToWords:m};return(0,p.jsxs)(`div`,{className:`min-h-screen bg-slate-100 p-4 sm:p-8 flex flex-col items-center select-none print:p-0 print:bg-white print:min-h-0 print:h-auto print:block`,children:[(0,p.jsx)(`style`,{children:`
        @media screen {
          .agreement-print-container {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
          }

          .agreement-page {
            width: 210mm;
            height: 297mm;
            max-height: 297mm;
            overflow: hidden;
            margin-bottom: 24px;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
            border: 1px solid #e2e8f0;
            background: white;
            padding: 7mm 14mm 6mm 14mm;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
          }
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 0 !important;
          }

          html, body, #root {
            background: white !important;
            color: black !important;
            font-family: Arial, 'Segoe UI', Inter, sans-serif !important;
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            overflow: visible !important;
            overflow-x: visible !important;
            overflow-y: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            position: static !important;
          }

          div {
            max-height: none !important;
          }

          .no-print, nav, header, aside, .navbar, .sidebar {
            display: none !important;
          }

          .agreement-print-container {
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
            display: block !important;
          }

          .agreement-page {
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            padding: 7mm 14mm 6mm 14mm !important;
            box-sizing: border-box !important;
            page-break-after: always !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            overflow: hidden !important;
            background: white !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
          }

          .agreement-page:last-child {
            page-break-after: avoid !important;
            break-after: avoid !important;
          }
        }
      `}),(0,p.jsxs)(`div`,{className:`w-full max-w-[210mm] flex items-center justify-between gap-4 mb-6 print:hidden`,children:[(0,p.jsxs)(`button`,{onClick:()=>t(-1),className:`flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs text-slate-700 transition cursor-pointer shadow-sm`,children:[(0,p.jsx)(r,{size:16}),` Back`]}),(0,p.jsxs)(`button`,{onClick:w,className:`flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-emerald-500/20 transition cursor-pointer border-none`,children:[(0,p.jsx)(n,{size:16}),` Print / Save PDF (`,G,` Agreement)`]})]}),(0,p.jsx)(`div`,{className:`agreement-print-container w-full`,children:(0,p.jsx)(d,{...re})}),(0,p.jsx)(`div`,{className:`w-full max-w-[210mm] flex items-center justify-center gap-4 mt-8 mb-4 print:hidden`,children:(0,p.jsxs)(`button`,{onClick:w,className:`flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-emerald-500/20 transition cursor-pointer border-none`,children:[(0,p.jsx)(n,{size:16}),` Print / Save PDF (`,G,` Agreement)`]})})]})};export{h as default};